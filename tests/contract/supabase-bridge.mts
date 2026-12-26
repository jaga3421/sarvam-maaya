import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Speaks the small part of Supabase's HTTP interface that our store and its tests use, on top of a PostgreSQL on
// this machine. It shows that our adapter and our SQL work together. It does not show that Supabase itself
// behaves the same: for that, the same tests run against a test project.

const text = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`;
const literal = (value: unknown) => (value === null ? "null" : text(typeof value === "object" ? JSON.stringify(value) : value));
const isName = (name: string | undefined): name is string => !!name && /^[a-z_]+$/.test(name);

interface Answer { status: number; body: unknown }
interface Person { userId: string; isAnonymous: boolean; email?: string; password?: string }
/** One sign-in and all its refresh tokens in order. The last one is the current one. */
interface Renewals { id: string; person: Person; tokens: string[]; renewedAt: number }

// Sessions as Supabase makes them: a token signed with ES256, whose public key anybody may read.
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const KEY_ID = randomUUID();
const JWKS = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: KEY_ID, alg: "ES256", use: "sig", key_ops: ["verify"] }] };
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const makeToken = ({ id, person: { userId, isAnonymous, email = "" } }: Renewals, seconds: number): string => {
  const now = Math.floor(Date.now() / 1000);
  const text = `${part({ alg: "ES256", kid: KEY_ID, typ: "JWT" })}.${part({ sub: userId, role: "authenticated", aud: "authenticated", is_anonymous: isAnonymous, email, session_id: id, iat: now, exp: now + seconds })}`;
  return `${text}.${sign("sha256", Buffer.from(text), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
};
/** What a token of ours says, while it is still good. */
function claimsOf(token: string): { sub: string; session_id: string } | null {
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) return null;
  const isOurs = verify("sha256", Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
  if (!isOurs) return null;
  const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as { sub: string; session_id: string; exp: number };
  return claims.exp > Date.now() / 1000 ? claims : null;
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

  /** What each refresh token stands for, every session that has not ended, and everybody with an address. */
  const refresh = new Map<string, Renewals>();
  const sessions = new Map<string, Renewals>();
  const accounts = new Map<string, Person>();
  /** Seconds that a new token is good for. A test makes it short to see a session being renewed. */
  let life = 3_600;
  /** Seconds in which an older refresh token still works. Supabase's own default. */
  let reuse = 10;
  const start = (person: Person): Answer => {
    const renewals = { id: randomUUID(), person, tokens: [], renewedAt: Date.now() };
    sessions.set(renewals.id, renewals);
    addToken(renewals);
    return give(renewals);
  };
  const addToken = (renewals: Renewals): void => {
    const token = randomUUID();
    renewals.tokens.push(token);
    refresh.set(token, renewals);
  };
  const userOf = ({ userId, isAnonymous, email = "" }: Person) => ({
    id: userId, aud: "authenticated", role: "authenticated", email, is_anonymous: isAnonymous, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
  });
  const give = (renewals: Renewals): Answer => ({
    status: 200,
    body: {
      access_token: makeToken(renewals, life), refresh_token: renewals.tokens.at(-1), token_type: "bearer", expires_in: life,
      expires_at: Math.floor(Date.now() / 1000) + life, user: userOf(renewals.person),
    },
  });
  /** Ends sessions, and with them all their refresh tokens. */
  const end = (which: (renewals: Renewals) => boolean): void => {
    for (const renewals of [...sessions.values()].filter(which)) {
      sessions.delete(renewals.id);
      renewals.tokens.forEach((one) => refresh.delete(one));
    }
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
      end((one) => one === renewals);
      return refused("refresh_token_already_used");
    }
    if (behind === 0) addToken(renewals);
    renewals.renewedAt = Date.now();
    return give(renewals);
  };
  const refused = (code: string, status = 400): Answer => ({ status, body: { code, error_code: code, message: "refused" } });
  const addUser = (id: string) => run(`insert into auth.users values (${text(id)})`);

  /** Checks an address and a password as Supabase does, with "Confirm email" off. Null when they are fine. */
  const problemWith = ({ email, password }: Record<string, string>, own?: Person): Answer | null => {
    const known = accounts.get(email?.toLowerCase() ?? "");
    if (password !== undefined && password.length < 8) return { status: 422, body: { code: "weak_password", message: "refused", weak_password: { reasons: ["length"] } } };
    if (email !== undefined && !/^[^@\s]+@[^@\s]+$/.test(email)) return refused("validation_failed");
    return known && known !== own ? refused(own ? "email_exists" : "user_already_exists", 422) : null;
  };

  /** The accounts part. It keeps passwords as they are, so this must never be reachable from outside. */
  const auth = async (path: string, method: string, query: URLSearchParams, body: Record<string, string>, token: string, isServer: boolean): Promise<Answer> => {
    if (path === "/.well-known/jwks.json") return { status: 200, body: JWKS };
    if (path === "/test/life") {
      life = Number(body.seconds ?? life);
      reuse = Number(body.reuse ?? reuse);
      return { status: 200, body: {} };
    }
    if (path === "/signup") {
      const problem = body.email === undefined ? null : problemWith(body);
      if (problem) return problem;
      const email = body.email?.toLowerCase();
      const person: Person = { userId: randomUUID(), isAnonymous: !email, email, password: body.password };
      await addUser(person.userId);
      if (email) accounts.set(email, person);
      return start(person);
    }
    if (path === "/token") {
      if (query.get("grant_type") === "refresh_token") return renew(body.refresh_token!);
      const person = accounts.get(body.email!.toLowerCase());
      return person && person.password === body.password ? start(person) : refused("invalid_credentials");
    }
    const session = sessions.get(claimsOf(token)?.session_id ?? "");
    if (path === "/logout") {
      end((one) => (query.get("scope") === "local" ? one === session : one.person === session?.person));
      return { status: 204, body: null };
    }
    if (path === "/user") {
      if (!session) return refused("session_not_found", 403);
      const { person } = session;
      if (method === "GET") return { status: 200, body: userOf(person) };
      // With an account only a mail to the new address changes it, and there is no mail here.
      if (person.email && body.email && body.email.toLowerCase() !== person.email) return refused("email_address_not_authorized");
      const problem = problemWith(body, person);
      if (problem) return problem;
      if (person.password !== undefined && body.password !== undefined) {
        // "Require current password" is on.
        if (body.current_password !== person.password) return refused(body.current_password ? "current_password_mismatch" : "current_password_required");
        if (body.password === person.password) return refused("same_password", 422);
      }
      if (body.password !== undefined) end((one) => one.person === person && one !== session);
      Object.assign(person, { password: body.password ?? person.password, ...(body.email && { email: body.email.toLowerCase(), isAnonymous: false }) });
      if (person.email) accounts.set(person.email, person);
      return { status: 200, body: userOf(person) };
    }
    if (!isServer) return { status: 403, body: { code: "not_admin", message: "not allowed" } };
    if (method === "POST") {
      const { status, body: failed } = await addUser(body.id!);
      if (status === 200 && body.email) accounts.set(body.email.toLowerCase(), { userId: body.id!, isAnonymous: false, email: body.email, password: body.password });
      return status === 200 ? { status, body: { id: body.id } } : { status: 422, body: failed };
    }
    const id = path.split("/").at(-1);
    end(({ person }) => person.userId === id);
    for (const [email, { userId }] of accounts) if (userId === id) accounts.delete(email);
    const { body: count } = await run(`with gone as (delete from auth.users where id = ${text(id)} returning 1) select count(*) from gone`);
    return count === 1 ? { status: 200, body: {} } : { status: 404, body: { code: "user_not_found", message: "User not found" } };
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
      const { apikey, authorization = "" } = request.headers;
      if (apikey !== keys.secret && apikey !== keys.publishable) return reply({ status: 401, body: { message: "Invalid API key" } });
      const isServer = apikey === keys.secret;
      const token = authorization.replace(/^Bearer /, "");
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}") as Record<string, string>;
      if (pathname.startsWith("/auth/v1/")) return reply(await auth(pathname.slice("/auth/v1".length), request.method!, searchParams, body, token, isServer));

      const person = claimsOf(token)?.sub;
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
