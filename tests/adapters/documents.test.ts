import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sarvamDocuments } from "@/adapters/sarvam/documents";

const FILE = { bytes: new Uint8Array([1, 2, 3]), type: "image/jpeg" as const };
const usage = (pages_total = 1) => ({ pages_total, pages_processed: pages_total, pages_succeeded: pages_total, pages_failed: 0 });
const status = (name: string, pages?: number) => () => Response.json({ job_id: "job-1", status: name, usage: usage(pages) });
const LINK = "https://files.test/secret-page.jpg?signature=secret";
const RESULTS = {
  job_id: "job-1", status: "completed", usage: usage(), result: { height: "168 cm", weight: null },
  annotations: {
    height: { confidence: 0.98, normalized_value: "secret", sources: [{ page_num: 1, document_id: "d", filename: "secret.jpg", bbox_norm: [0, 0, 1, 1], url: LINK }] },
    weight: { confidence: 0, sources: [] }, days: [{ label: { confidence: 1, sources: [] } }],
  },
  documents: [{ source_file: { url: LINK } }], source_map: { d: { filename: "secret.jpg" } },
};
const answers = (...list: (() => Response | Promise<Response>)[]) => {
  let calls = 0;
  const mock = vi.fn<typeof fetch>(async () => list[Math.min(calls++, list.length - 1)]!());
  vi.stubGlobal("fetch", mock);
  return mock;
};
const refusal = (code: number, headers: Record<string, string> = {}) => () => Response.json({ error: { message: "secret words" } }, { status: code, headers });
const start = () => sarvamDocuments("the-key").start(FILE, "measurements", "ta-IN");
const read = () => sarvamDocuments("the-key").read("job-1");
let log: string[];
beforeEach(() => {
  log = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void log.push(line));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("sends one form with the page, and a file name of our own", async () => {
  const mock = answers(() => Response.json({ job_id: "job-1", status: "pending" }, { status: 201 }));
  expect(await start()).toEqual({ jobId: "job-1" });
  const [address, init] = mock.mock.calls[0]!;
  expect(address).toBe("https://api.sarvam.ai/doc-ai/v1/job/extract");
  expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "api-subscription-key": "the-key" } });
  const { file, schema, ...fields } = Object.fromEntries(init!.body as FormData);
  expect(fields).toEqual({ mode: "basic", output_format: "json", model: "sarvam-vision-v1", language: "ta-IN" });
  expect(file).toMatchObject({ name: "page.jpg", type: "image/jpeg", size: 3 });
  expect(Object.keys((JSON.parse(schema as string) as { properties: object }).properties)).toEqual(expect.arrayContaining(["date", "height", "weight", "waist", "unit", "neck", "left_calf", "plank"]));
});

it.each([
  [400, "UNSUPPORTED_MEDIA", 400], [422, "UNSUPPORTED_MEDIA", 422], [413, "TOO_LARGE", 413], [500, "UPSTREAM", 500],
  [401, "UPSTREAM", "credit or key"], [402, "UPSTREAM", "credit or key"], [403, "UPSTREAM", "credit or key"],
])("status %i gives %s after one try, and the log has no words", async (code, error, logged) => {
  const mock = answers(refusal(code));
  await expect(start()).rejects.toMatchObject({ code: error });
  expect(mock).toHaveBeenCalledTimes(1);
  expect(log).toEqual([JSON.stringify({ upstream: "documents", status: logged })]);
});

it.each([[429, "3600", 2_000], [503, "1", 1_000], [429, "soon", 1_000]])("status %i with Retry-After %s is tried once more after %i ms", async (code, after, wait) => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const mock = answers(refusal(code, { "retry-after": after }));
  const failed = expect(start()).rejects.toMatchObject({ code: "UPSTREAM" });
  await vi.advanceTimersByTimeAsync(wait - 1);
  expect(mock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await failed;
  expect(mock).toHaveBeenCalledTimes(2);
});

it("gives only the values and how sure they are: no link, no file name, no place on the page", async () => {
  const mock = answers(status("completed"), () => Response.json(RESULTS));
  const job = await read();
  expect(job).toEqual({
    state: "done", result: { height: "168 cm", weight: null },
    annotations: { height: { confidence: 0.98, sources: [{ page_num: 1 }] }, weight: { confidence: 0, sources: [] }, days: [{ label: { confidence: 1, sources: [] } }] },
  });
  expect(JSON.stringify(job)).not.toMatch(/secret|https/);
  expect(mock.mock.calls.map(([address]) => address)).toEqual(["status", "results"].map((part) => `https://api.sarvam.ai/doc-ai/v1/job/job-1/${part}`));
});

it.each([
  ["pending", 1, { state: "reading" }], ["running", 1, { state: "reading" }], ["failed", 1, { state: "failed", reason: "unreadable" }],
  ["rejected", 1, { state: "failed", reason: "unreadable" }], ["partially_completed", 2, { state: "failed", reason: "unreadable" }],
  ["completed", 4, { state: "failed", reason: "too_long" }],
])("a %s job of %i pages is not asked for its results", async (name, pages, expected) => {
  const mock = answers(status(name, pages));
  expect(await read()).toEqual(expected);
  expect(mock).toHaveBeenCalledTimes(1);
});

it.each([
  ["broken JSON", () => new Response("<html>secret words")], ["no result", () => Response.json({ ...RESULTS, result: "secret words" })],
  ["far too much", () => Response.json({ ...RESULTS, result: { height: "x".repeat(1_000_001) } })],
])("results with %s are unreadable", async (_, results) => {
  answers(status("completed"), results);
  expect(await read()).toEqual({ state: "failed", reason: "unreadable" });
});

it("no connection, a lost job and an unknown status are errors without the words", async () => {
  for (const answer of [() => Promise.reject(new TypeError("secret words")), refusal(404), status("secret")]) {
    answers(answer);
    await expect(read()).rejects.toMatchObject({ code: "UPSTREAM", message: "UPSTREAM" });
  }
  expect(log).toHaveLength(3);
  expect(log.join()).not.toMatch(/secret|job-1/);
});
