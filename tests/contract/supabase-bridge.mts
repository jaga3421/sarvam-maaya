import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, verify } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Speaks the small part of Supabase's HTTP interface that our store and its tests use, on top of a PostgreSQL on
// this machine. It shows that our adapter and our SQL work together. It does not show that Supabase itself
// behaves the same: for that, the same tests run against a test project.

const text = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`;
const literal = (value: unknown) => (value === null ? "null" : text(typeof value === "object" ? JSON.stringify(value) : value));
const isName = (name: string | undefined): name is string => !!name && /^[a-z_]+$/.test(name);

interface Answer { status: number; body: unknown }
interface Session { userId: string; isAnonymous: boolean }
/** One sign-in and all its refresh tokens in order. The last one is the current one. */
interface Renewals { session: Session; tokens: string[]; renewedAt: number }

// Sessions as Supabase makes them: a token signed with ES256, whose public key anybody may read.
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const KEY_ID = randomUUID();
const JWKS = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: KEY_ID, alg: "ES256", use: "sig", key_ops: ["verify"] }] };
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const makeToken = ({ userId, isAnonymous }: Session, seconds: number): string => {
  const now = Math.floor(Date.now() / 1000);
  const text = `${part({ alg: "ES256", kid: KEY_ID, typ: "JWT" })}.${part({ sub: userId, role: "authenticated", aud: "authenticated", is_anonymous: isAnonymous, iat: now, exp: now + seconds })}`;
  return `${text}.${sign("sha256", Buffer.from(text), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
};
/** The person of a token of ours that is still good. */
function personOf(token: string): string | null {
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) return null;
  const isOurs = verify("sha256", Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
  if (!isOurs) return null;
  const { sub, exp } = JSON.parse(Buffer.from(body, "base64url").toString()) as { sub: string; exp: number };
  return exp > Date.now() / 1000 ? sub : null;
}

export async function startBridge(socket: string, keys: { publishable: string; secret: string }): Promise<string> {
  const run = (sql: string) => new Promise<Answer>((resolve, reject) => {
    const psql = spawn("psql", ["-h", socket, "-U", "postgres", "-d", "http", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"]);
    let [out, error] = ["", ""];
    psql.stdout.setEncoding("utf8").on("data", (part: string) => (out += part));
    psql.stderr.setEncoding("utf8").on("data", (part: string) => (error += part));
    psql.on("error", reject);
    psql.on("close", (code) => {
      if (code === 0) return resolve({ status: 200, body: JSON.parse(out.trim() || "null") });
      const [, state, message] = /ERROR:\s+(\w{5}): (.*)/.exec(error) ?? [];
      resolve({ status: state === "42501" ? 403 : 400, body: { code: state, message, details: null, hint: null } });
    });
    psql.stdin.end(sql);
  });

  /** What each refresh token and each code from Google stands for. */
  const refresh = new Map<string, Renewals>();
  const codes = new Map<string, { challenge: string; session: Session }>();
  /** Seconds that a new token is good for. A test makes it short to see a session being renewed. */
  let life = 3_600;
  /** Seconds in which an older refresh token still works. Supabase's own default. */
  let reuse = 10;
  const start = (session: Session): Answer => {
    const renewals = { session, tokens: [], renewedAt: Date.now() };
    addToken(renewals);
    return give(renewals);
  };
  const addToken = (renewals: Renewals): void => {
    const token = randomUUID();
    renewals.tokens.push(token);
    refresh.set(token, renewals);
  };
  const give = ({ session, tokens }: Renewals): Answer => {
    const user = {
      id: session.userId, aud: "authenticated", role: "authenticated", is_anonymous: session.isAnonymous, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
    };
    return { status: 200, body: { access_token: makeToken(session, life), refresh_token: tokens.at(-1), token_type: "bearer", expires_in: life, expires_at: Math.floor(Date.now() / 1000) + life, user } };
  };
  /**
   * As Supabase's auth server does it (internal/tokens/service.go): a used token gets the current one again, for a short
   * time after the last renewal. The one just before the current one always does, because the answer may have been lost.
   * Any other is taken for stolen, and ends the whole sign-in.
   */
  const renew = (token: string): Answer => {
    const renewals = refresh.get(token);
    if (!renewals) return refused("refresh_token_not_found");
    const { tokens } = renewals;
    const behind = tokens.length - 1 - tokens.indexOf(token);
    if (behind > 1 && Date.now() - renewals.renewedAt >= reuse * 1000) {
      tokens.forEach((one) => refresh.delete(one));
      return refused("refresh_token_already_used");
    }
    if (behind === 0) addToken(renewals);
    renewals.renewedAt = Date.now();
    return give(renewals);
  };
  const refused = (code: string, status = 400): Answer => ({ status, body: { code, error_code: code, message: "refused" } });
  const addUser = (id: string) => run(`insert into auth.users values (${text(id)})`);

  /** The accounts part. It takes any password, so this must never be reachable from outside. */
  const auth = async (path: string, method: string, query: URLSearchParams, body: Record<string, string>, token: string, isServer: boolean): Promise<Answer> => {
    if (path === "/.well-known/jwks.json") return { status: 200, body: JWKS };
    if (path === "/test/life") {
      life = Number(body.seconds ?? life);
      reuse = Number(body.reuse ?? reuse);
      return { status: 200, body: {} };
    }
    if (path === "/signup") {
      const session = { userId: randomUUID(), isAnonymous: true };
      await addUser(session.userId);
      return start(session);
    }
    if (path === "/token") {
      switch (query.get("grant_type")) {
        case "password": return start({ userId: body.email!.split("@")[0]!, isAnonymous: false });
        case "refresh_token": return renew(body.refresh_token!);
        case "pkce": {
          const code = codes.get(body.auth_code!);
          codes.delete(body.auth_code!);
          const isSame = code?.challenge === createHash("sha256").update(body.code_verifier ?? "").digest("base64url");
          return code && isSame ? start(code.session) : refused("bad_code_verifier");
        }
        default: return refused("bad_grant");
      }
    }
    if (path === "/logout") {
      const userId = personOf(token);
      for (const [key, { session }] of refresh) if (session.userId === userId) refresh.delete(key);
      return { status: 204, body: null };
    }
    if (!isServer) return { status: 403, body: { code: "not_admin", message: "not allowed" } };
    if (method === "POST") {
      const { status, body: failed } = await addUser(body.id!);
      return status === 200 ? { status, body: { id: body.id } } : { status: 422, body: failed };
    }
    const id = path.split("/").at(-1);
    const { body: count } = await run(`with gone as (delete from auth.users where id = ${text(id)} returning 1) select count(*) from gone`);
    return count === 1 ? { status: 200, body: {} } : { status: 404, body: { code: "user_not_found", message: "User not found" } };
  };

  /** Plays Google and Supabase together: everybody who comes here is a new person, and goes back with a code. */
  const authorize = async (query: URLSearchParams): Promise<string> => {
    const session = { userId: randomUUID(), isAnonymous: false };
    await addUser(session.userId);
    const code = randomBytes(16).toString("hex");
    codes.set(code, { challenge: query.get("code_challenge") ?? "", session });
    const back = new URL(query.get("redirect_to")!);
    back.searchParams.set("code", code);
    return back.href;
  };

  const sqlFor = (path: string, method: string, body: Record<string, unknown>): string | null => {
    const [first, second] = path.slice(1).split("/");
    if (first === "rpc" && isName(second)) {
      const args = Object.entries(body).filter(([name]) => isName(name)).map(([name, value]) => `${name} => ${literal(value)}`);
      return `select to_jsonb(public.${second}(${args.join(", ")}))`;
    }
    if (!isName(first)) return null;
    if (method === "GET") return `select coalesce(jsonb_agg(t), '[]') from public.${first} t`;
    if (method === "POST") return `insert into public.${first} default values`;
    if (method === "PATCH") return `update public.${first} set user_id = user_id`;
    return method === "DELETE" ? `delete from public.${first}` : null;
  };

  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    // A browser asks from the address of the app.
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": request.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*" };
    const reply = ({ status, body }: Answer) =>
      response.writeHead(status, { "content-type": "application/json", ...cors }).end(status === 204 ? undefined : JSON.stringify(body));
    try {
      const { pathname, searchParams } = new URL(request.url!, "http://localhost");
      if (request.method === "OPTIONS") return reply({ status: 204, body: null });
      if (pathname === "/auth/v1/authorize") return response.writeHead(302, { location: await authorize(searchParams) }).end();
      const { apikey, authorization = "" } = request.headers;
      if (apikey !== keys.secret && apikey !== keys.publishable) return reply({ status: 401, body: { message: "Invalid API key" } });
      const isServer = apikey === keys.secret;
      const token = authorization.replace(/^Bearer /, "");
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}") as Record<string, string>;
      if (pathname.startsWith("/auth/v1/")) return reply(await auth(pathname.slice("/auth/v1".length), request.method!, searchParams, body, token, isServer));

      const person = personOf(token);
      // PostgREST refuses a token that is over or not ours. The public key itself comes as one too, for a visitor without a session.
      if (!isServer && !person && token !== keys.publishable) return reply({ status: 401, body: { code: "PGRST301", message: "JWT refused" } });
      const role = isServer ? "service_role" : person ? "authenticated" : "anon";
      const sql = pathname.startsWith("/rest/v1/") ? sqlFor(pathname.slice("/rest/v1".length), request.method!, body) : null;
      if (!sql) return reply({ status: 404, body: { code: "PGRST202", message: "Not found" } });
      return reply(await run(`set request.jwt.claim.sub = ${text(isServer ? "" : (person ?? ""))}; set role ${role}; ${sql}`));
    } catch {
      return reply({ status: 500, body: { message: "The test bridge failed" } });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
