import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startRedis } from "./redis-bridge.mts";
import { startBridge } from "./supabase-bridge.mts";

// `pnpm test:db` runs the database tests against a real PostgreSQL on this machine, if it is installed.
// It makes its own empty server in a temporary folder, reachable only through a socket in that folder,
// and removes it at the end. It never connects to any other database.
// `pnpm test:db pnpm test:e2e signin.spec` runs that command instead, for browser tests with STORE=supabase.

const folder = mkdtempSync(join(tmpdir(), "maaya-db-"));
const data = join(folder, "data");
const run = (command: string, args: string[]) => spawnSync(command, args, { encoding: "utf8" });

const made = run("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C", "--no-sync"]);
if (made.status !== 0) {
  rmSync(folder, { recursive: true, force: true });
  console.error(made.error ? "PostgreSQL is not installed, so the database tests were not run." : made.stderr);
  process.exit(1);
}
const server = spawn("postgres", ["-D", data, "-k", folder, "-c", "listen_addresses=", "-c", "fsync=off"], { stdio: "ignore" });
const stopped = new Promise((resolve) => server.on("exit", resolve));
const stop = async (code: number) => {
  server.kill("SIGINT");
  await stopped;
  rmSync(folder, { recursive: true, force: true });
  process.exit(code);
};
process.on("SIGINT", () => void stop(130));
process.on("SIGTERM", () => void stop(143));

for (let i = 0; run("pg_isready", ["-h", folder, "-U", "postgres"]).status !== 0; i++) {
  if (i === 100) {
    console.error("PostgreSQL did not start.");
    await stop(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
}
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const migrations = ["0001_tables", "0002_security", "0003_functions"].map((name) => here(`../../supabase/migrations/${name}.sql`));
for (const name of ["sql", "http"]) {
  const files = [here("supabase-stand-in.sql"), ...migrations].flatMap((path) => ["-f", path]);
  const base = ["-h", folder, "-U", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1"];
  run("createdb", ["-h", folder, "-U", "postgres", name]);
  // Roles belong to the whole server, so the second database already has them.
  const loaded = run("psql", [...base, "-d", name, ...files]);
  if (loaded.status !== 0) {
    console.error(loaded.stderr);
    await stop(1);
  }
}
const redis = await startRedis();
const keys = { publishable: `test-public-${randomUUID()}`, secret: `test-server-${randomUUID()}` };
const env = {
  ...process.env, DB_TEST_SOCKET: folder, SUPABASE_TEST_URL: await startBridge(folder, keys),
  SUPABASE_TEST_PUBLISHABLE_KEY: keys.publishable, SUPABASE_TEST_SECRET_KEY: keys.secret,
  KV_TEST_URL: redis.url, KV_TEST_TOKEN: redis.token,
};
const files = ["database", "supabase", "sign-in"].map((name) => `tests/contract/${name}.test.ts`);
const [command, ...args] = process.argv.length > 2 ? process.argv.slice(2) : ["pnpm", "exec", "vitest", "run", ...files];
const tests = spawn(command!, args, { stdio: "inherit", env });
tests.on("exit", (code) => void stop(code ?? 1));
