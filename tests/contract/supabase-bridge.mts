import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Speaks the small part of Supabase's HTTP interface that our store and its tests use, on top of a PostgreSQL on
// this machine. It shows that our adapter and our SQL work together. It does not show that Supabase itself
// behaves the same: for that, the same tests run against a test project.

const text = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`;
const literal = (value: unknown) => (value === null ? "null" : text(typeof value === "object" ? JSON.stringify(value) : value));
const isName = (name: string | undefined): name is string => !!name && /^[a-z_]+$/.test(name);

interface Answer { status: number; body: unknown }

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

  /** Accounts. A session's token is just the person's ID, so this must never be reachable from outside. */
  const auth = async (path: string, method: string, body: Record<string, string>, isServer: boolean): Promise<Answer> => {
    if (path === "/token") {
      const id = body.email!.split("@")[0]!;
      const user = { id, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
      return { status: 200, body: { access_token: `user.${id}`, refresh_token: "none", token_type: "bearer", expires_in: 3_600, user } };
    }
    if (!isServer) return { status: 403, body: { code: "not_admin", message: "not allowed" } };
    if (method === "POST") {
      const { status, body: failed } = await run(`insert into auth.users values (${text(body.id)})`);
      return status === 200 ? { status, body: { id: body.id } } : { status: 422, body: failed };
    }
    const id = path.split("/").at(-1);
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
    const reply = ({ status, body }: Answer) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    try {
      const { pathname } = new URL(request.url!, "http://localhost");
      const { apikey, authorization = "" } = request.headers;
      if (apikey !== keys.secret && apikey !== keys.publishable) return reply({ status: 401, body: { message: "Invalid API key" } });
      const isServer = apikey === keys.secret;
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}") as Record<string, string>;
      if (pathname.startsWith("/auth/v1/")) return reply(await auth(pathname.slice("/auth/v1".length), request.method!, body, isServer));

      const person = /^Bearer user\.([0-9a-f-]{36})$/.exec(authorization)?.[1];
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
