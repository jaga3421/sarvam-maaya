import { spawn } from "node:child_process";
import { createECDH } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// `pnpm test:e2e` builds the app once and then runs every browser test in small jobs: one test file on one window size,
// each with its own servers and so its own memory store. At most two jobs run at the same time, the longest first, so both
// lanes end at about the same moment. The last lines are one list of all that failed. Anything after the command goes to
// Playwright: `pnpm test:e2e voice.spec`. Settings:
//   E2E_PARTS  how many lanes, 2 without it, and never more. Use 1 when tests fail only because the machine is busy.
//   E2E_PORT   the first port, 3390 without it. Every lane takes two: part 1 has 3390 and 3391, part 2 has 3392 and 3393.

const parts = Number(process.env.E2E_PARTS ?? 2);
const firstPort = Number(process.env.E2E_PORT ?? 3390);
if (![1, 2].includes(parts) || !Number.isInteger(firstPort)) throw new Error("E2E_PARTS must be 1 or 2, and E2E_PORT a whole number.");
const args = process.argv.slice(2);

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

interface Suite { file: string; suites?: Suite[]; specs?: { title: string; line: number; tests: { projectName: string; status: string }[] }[] }
interface Test { file: string; project: string; title: string; line: number; status: string }
/** All tests in a report of Playwright, or null without a whole one. */
function testsIn(path: string): Test[] | null {
  const walk = ({ suites = [], specs = [] }: Suite, titles: string[]): Test[] => [
    ...specs.flatMap(({ title, line, tests }) => tests.map(({ projectName, status }) => ({ file: "", project: projectName, title: [...titles, title].join(" › "), line, status }))),
    ...suites.flatMap((suite) => walk(suite, [...titles, (suite as Suite & { title: string }).title])),
  ];
  try {
    const { suites } = JSON.parse(readFileSync(path, "utf8")) as { suites: Suite[] };
    return suites.flatMap((suite) => walk(suite, []).map((test) => ({ ...test, file: suite.file })));
  } catch {
    return null;
  }
}

const reports = mkdtempSync(join(tmpdir(), "browser-tests-"));
process.on("exit", () => rmSync(reports, { recursive: true, force: true }));

const listed = await run("list", ["playwright", "test", ...args, "--list", "--reporter=json"], { PLAYWRIGHT_JSON_OUTPUT_NAME: join(reports, "all.json") });
const all = testsIn(join(reports, "all.json"));
if (listed !== 0 || isStopped || !all?.length) {
  console.log("No tests to run.");
  process.exit(listed || 1);
}

const built = await run("build", ["next", "build"], env);
if (built !== 0 || isStopped) process.exit(built || 130);

// The length of a file is a fair guess of how long its tests take.
const lengthOf = (file: string) => readFileSync(join("tests/e2e", file), "utf8").length;
const jobs = [...new Set(all.map(({ file, project }) => `[${project}] › ${file}`))]
  .map((line) => ({ line, tests: all.filter(({ file, project }) => line === `[${project}] › ${file}`) }))
  .toSorted((one, other) => lengthOf(other.tests[0]!.file) - lengthOf(one.tests[0]!.file));
const waiting = [...jobs];
const failed: string[] = [];
let passed = 0;
let skipped = 0;
rmSync("test-results", { recursive: true, force: true });

async function runLane(lane: number): Promise<boolean> {
  let isGood = true;
  for (let job = waiting.shift(); job && !isStopped; job = waiting.shift()) {
    const { file, project } = job.tests[0]!;
    const name = `${file.replace(".spec.ts", "")}-${project}`;
    const [list, report] = [join(reports, `${name}.txt`), join(reports, `${name}.json`)];
    writeFileSync(list, `${job.line}\n`);
    const start = Date.now();
    const code = await run(`part ${lane + 1}`, ["playwright", "test", ...args, `--test-list=${list}`, "--reporter=list,json", `--output=test-results/${name}`],
      { E2E_PORT: String(firstPort + 2 * lane), PLAYWRIGHT_JSON_OUTPUT_NAME: report });
    const done = testsIn(report) ?? [];
    const bad = done.filter(({ status }) => status === "unexpected" || status === "flaky");
    passed += done.filter(({ status }) => status === "expected").length;
    skipped += done.filter(({ status }) => status === "skipped").length;
    failed.push(...bad.map(({ title, line, status }) => `[${project}] ${file}:${line} › ${title}${status === "flaky" ? " (only at the first try)" : ""}`));
    // Never silent about tests that did not run, for example because a server did not start.
    if (done.length !== job.tests.length) failed.push(`[${project}] ${file}: ${done.length} of ${job.tests.length} tests ran`);
    else if (code !== 0 && bad.length === 0) failed.push(`[${project}] ${file}: ended with code ${code}`);
    if (code !== 0) isGood = false;
    console.log(`[part ${lane + 1}] ${name}: ${code === 0 ? "passed" : "failed"}, ${done.length} tests, ${Math.round((Date.now() - start) / 1000)} s`);
  }
  return isGood;
}

const lanes = await Promise.all(Array.from({ length: parts }, (_, lane) => runLane(lane)));
if (isStopped) failed.push("Stopped before the end.");
lanes.forEach((isGood, lane) => console.log(`Part ${lane + 1} of ${parts}: ${isGood ? "passed" : "failed"}`));
console.log(`${passed} of ${all.length} tests passed${skipped > 0 ? `, ${skipped} skipped` : ""}.`);
if (failed.length > 0) console.log(`Failed:\n${failed.map((line) => `  ${line}`).join("\n")}`);
process.exit(isStopped ? 130 : failed.length > 0 ? 1 : 0);
