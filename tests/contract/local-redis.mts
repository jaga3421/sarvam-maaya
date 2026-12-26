import { spawn } from "node:child_process";
import { startRedis } from "./redis-bridge.mts";

// `pnpm test:kv` runs the store tests against a real Redis on this machine, if redis-server is installed.

process.on("SIGINT", () => process.exit(130));
process.on("SIGTERM", () => process.exit(143));
const { url, token } = await startRedis();
const env = { ...process.env, KV_TEST_URL: url, KV_TEST_TOKEN: token };
const tests = spawn("pnpm", ["exec", "vitest", "run", "tests/contract/kv.test.ts"], { stdio: "inherit", env });
tests.on("exit", (code) => process.exit(code ?? 1));
