import { spawn } from "node:child_process";
import { createECDH } from "node:crypto";
import { createInterface } from "node:readline";

// `pnpm test:e2e` builds the app once and then runs the browser tests in parts at the same time, each part with its own
// servers and so its own memory store. Together the parts run every test. Anything after the command goes to Playwright:
// `pnpm test:e2e voice.spec`. Settings:
//   E2E_PARTS  how many parts, 2 without it. Use 1 when tests fail only because the machine is busy, or for a few tests.
//   E2E_PORT   the first port, 3390 without it. Every part takes two: part 1 has 3390 and 3391, part 2 has 3392 and 3393.

const parts = Number(process.env.E2E_PARTS ?? 2);
const firstPort = Number(process.env.E2E_PORT ?? 3390);
if (!Number.isInteger(parts) || parts < 1 || !Number.isInteger(firstPort)) throw new Error("E2E_PARTS and E2E_PORT must be whole numbers.");

// The public push key is built in, so the servers of all parts need the one from the build.
const pushKeys = createECDH("prime256v1");
pushKeys.generateKeys();
process.env.E2E_BUILT_WITH = pushKeys.getPrivateKey("base64url");
const { env } = await import("../playwright.config.ts");

const running = new Set<ReturnType<typeof spawn>>();
let isStopped = false;

/** Runs a command to its end. Its lines get a name in front, so that two at the same time stay readable. */
function run(name: string, args: string[], more: Record<string, string>) {
  return new Promise<number>((resolve, reject) => {
    const child = spawn("pnpm", ["exec", ...args], { env: { ...process.env, ...more }, stdio: ["ignore", "pipe", "pipe"] });
    running.add(child);
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on("line", (line) => console.log(`[${name}] ${line}`));
    }
    child.on("error", reject);
    child.on("close", (code) => {
      running.delete(child);
      resolve(code ?? 1);
    });
  });
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    isStopped = true;
    // Playwright stops its servers on this one.
    running.forEach((child) => child.kill("SIGINT"));
  });
}

const built = await run("build", ["next", "build"], env);
if (built !== 0 || isStopped) process.exit(built || 130);

const codes = await Promise.all(
  Array.from({ length: parts }, (_, index) =>
    run(
      `part ${index + 1}`,
      ["playwright", "test", ...process.argv.slice(2), `--shard=${index + 1}/${parts}`, `--output=test-results/part-${index + 1}`],
      { E2E_PORT: String(firstPort + 2 * index) },
    ),
  ),
);
codes.forEach((code, index) => console.log(`Part ${index + 1} of ${parts}: ${code === 0 ? "passed" : `failed (${code})`}`));
process.exit(isStopped ? 130 : Math.max(...codes));
