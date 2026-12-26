import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DocumentReply } from "@/contracts/documents";
import { apiFor, ApiError } from "@/features/api";
import { isTakenBack, onPermission, savePermission } from "@/features/documents/permission";
import { fit, prepare } from "@/features/documents/prepare";
import { readPage } from "@/features/documents/read";

const api = apiFor("me");
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const DRAFT = { kind: "plan" as const, days: [], emptyDays: [], hasMore: false, isCut: false };
const reading: DocumentReply = { state: "reading", waitMs: 2_000 };
const lost = () => new ApiError(0, "NETWORK", "", true);
function answers(...list: (DocumentReply | ApiError)[]) {
  vi.spyOn(api, "sendPage").mockResolvedValue({ ticket: "t", waitMs: 2_000 });
  let calls = 0;
  return vi.spyOn(api, "readPage").mockImplementation(async () => {
    const next = list[Math.min(calls++, list.length - 1)]!;
    if (next instanceof ApiError) throw next;
    return next;
  });
}
const read = (signal = new AbortController().signal) => readPage(api, "plan", new Blob(["x"]), signal);

it("asks every 2 seconds, and stops at the first answer", async () => {
  const asked = answers(reading, reading, { state: "done", draft: DRAFT });
  const outcome = read();
  await vi.advanceTimersByTimeAsync(5_999);
  expect(asked).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await outcome).toEqual({ state: "done", draft: DRAFT });
  expect(asked).toHaveBeenCalledTimes(3);
});

it("gives up after 60 seconds", async () => {
  const asked = answers(reading);
  const outcome = read();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await outcome).toEqual({ state: "nothing", problem: "late" });
  expect(asked).toHaveBeenCalledTimes(30);
});

it("goes on after two lost answers in a row, but not after three or after a refusal", async () => {
  answers(lost(), lost(), reading, lost(), lost(), { state: "done", draft: DRAFT });
  const fine = read();
  await vi.advanceTimersByTimeAsync(20_000);
  expect((await fine).state).toBe("done");
  for (const [error, calls] of [[lost(), 3], [new ApiError(404, "NOT_FOUND", "", false), 1]] as const) {
    vi.restoreAllMocks();
    const asked = answers(error);
    const failed = expect(read()).rejects.toBe(error);
    await vi.advanceTimersByTimeAsync(20_000);
    await failed;
    expect(asked).toHaveBeenCalledTimes(calls);
  }
});

it("asks no more after Stop", async () => {
  const asked = answers(reading);
  const stop = new AbortController();
  const failed = expect(read(stop.signal)).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(2_000);
  stop.abort();
  await vi.advanceTimersByTimeAsync(20_000);
  await failed;
  expect(asked).toHaveBeenCalledTimes(1);
});

it("asks nothing when it was stopped before the page had arrived", async () => {
  const asked = answers(reading);
  const stop = new AbortController();
  // As on a phone that cannot end the request: the answer still comes.
  vi.spyOn(api, "sendPage").mockImplementation(async () => {
    stop.abort();
    return { ticket: "t", waitMs: 2_000 };
  });
  const failed = expect(read(stop.signal)).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(20_000);
  await failed;
  expect(asked).not.toHaveBeenCalled();
});

it("tells the consent to the server in the order of the taps, and the last tap counts", async () => {
  const answered: (() => void)[] = [];
  const saved = vi.spyOn(api, "setConsent").mockImplementation(({ kind, granted }) => new Promise((resolve) => answered.push(() => resolve({ kind, granted } as never))));
  const told: boolean[] = [];
  const end = onPermission(api, (granted) => void told.push(granted));
  const [given, takenBack] = [savePermission(api, true), savePermission(api, false)];
  expect([told, isTakenBack(api)]).toEqual([[false], true]);
  await vi.advanceTimersByTimeAsync(0);
  expect(saved.mock.calls).toEqual([[{ kind: "documents", granted: true }]]);
  answered[0]!();
  await given;
  await vi.advanceTimersByTimeAsync(0);
  expect(saved).toHaveBeenLastCalledWith({ kind: "documents", granted: false });
  answered[1]!();
  await takenBack;
  expect(told).toEqual([false]);

  // Taken back stays taken back when it could not be saved.
  saved.mockRejectedValueOnce(lost());
  await expect(savePermission(api, false)).rejects.toThrow();
  expect(isTakenBack(api)).toBe(true);
  end();
});

it("makes a picture smaller and never larger", () => {
  expect([fit(4400, 3300), fit(3024, 4032), fit(800, 600), fit(9000, 1)]).toEqual([
    { width: 2200, height: 1650 }, { width: 1650, height: 2200 }, { width: 800, height: 600 }, { width: 2200, height: 1 },
  ]);
});

it("keeps a PDF as it is, up to 4 MB, whatever it is called", async () => {
  const pdf = await prepare(new Blob(["%PDF-1.7 ..."], { type: "image/png" }));
  expect("page" in pdf && [pdf.page.type, pdf.page.size]).toEqual(["application/pdf", 12]);
  expect(await prepare(new Blob(["%PDF-", new Uint8Array(4_000_000)]))).toEqual({ problem: "tooBig" });
});
