import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// `pnpm test:db` runs the database tests against a real PostgreSQL on this machine, if it is installed.
// It makes its own empty server in a temporary folder, reachable only through a socket in that folder,
// and removes it at the end. It never connects to any other database.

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
const env = { ...process.env, DB_TEST_SOCKET: folder };
const tests = spawn("pnpm", ["exec", "vitest", "run", "tests/contract/database.test.ts"], { stdio: "inherit", env });
tests.on("exit", (code) => void stop(code ?? 1));
