import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resumeReports, sendPain } from "@/features/pain/send";
import { hasDropped, rememberPerson, REPORTS, STOPPED } from "@/features/person";
import { setPerson } from "@/features/request";
import { resumeStopped, sendStop } from "@/features/stopped";

// Another tab has changed the person, and the server refuses what this one still sends about the person before.

const kept = new Map<string, string>();
let sent: { path: string; owner: string | null }[] = [];
let code = "OTHER_PERSON";
let leave = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  kept.clear();
  sent = [];
  code = "OTHER_PERSON";
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key),
  });
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    sent.push({ path: path.replace("/api/v1", ""), owner: new Headers(init.headers).get("x-maaya-owner") });
    return Response.json({ error: { code, message: "No.", retryable: false } }, { status: code === "NOT_SIGNED_IN" ? 401 : 403 });
  });
  leave = setPerson("asha");
  rememberPerson("asha");
});
afterEach(() => {
  leave();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** Longer than every pause between two tries. */
const wait = () => vi.advanceTimersByTimeAsync(60_000);
const left = () => [REPORTS, STOPPED].filter((key) => kept.has(key));
const nextPerson = async () => {
  leave();
  leave = setPerson("ravi");
  rememberPerson("ravi");
  resumeReports("ravi");
  resumeStopped("ravi");
  await wait();
};

it("drops a refused report, says so without words about it, and never sends it again", async () => {
  void sendPain("asha", { area: "knee", urgent: false, source: "set" }, "w1");
  expect(kept.get(REPORTS)).toContain("knee");
  await wait();
  expect([left(), hasDropped()]).toEqual([[], true]);
  await nextPerson();
  expect(sent).toEqual([{ path: "/pain", owner: "asha" }]);
  expect(hasDropped()).toBe(true);
  expect(JSON.stringify([...kept])).not.toMatch(/knee|asha/);
});

it("does the same with an urgent one and its stop", async () => {
  void sendPain("asha", { area: "knee", urgent: true, source: "set" }, "w2");
  expect(kept.get(STOPPED)).toContain("w2");
  await wait();
  expect([left(), hasDropped()]).toEqual([[], true]);
  await nextPerson();
  expect(sent).toEqual([{ path: "/pain", owner: "asha" }, { path: "/workouts/w2/decision", owner: "asha" }]);
  expect(JSON.stringify([...kept])).not.toMatch(/knee|asha|w2/);
});

it("does the same with what an earlier page left behind", async () => {
  kept.set(REPORTS, JSON.stringify([{ owner: "asha", area: "hip", at: new Date().toISOString() }]));
  kept.set(STOPPED, JSON.stringify([{ owner: "asha", workoutId: "w3" }]));
  resumeReports("asha");
  resumeStopped("asha");
  await wait();
  expect([left(), hasDropped()]).toEqual([[], true]);
  await nextPerson();
  expect(sent.map(({ path }) => path).sort()).toEqual(["/pain", "/workouts/w3/decision"]);
});

it("says nothing about a stop that the next page has dropped already, and whose words were closed", async () => {
  sendStop("asha", "w4");
  await wait();
  expect([sent.length, hasDropped()]).toEqual([1, false]);
});

it("still keeps both for the same person when only the session has ended", async () => {
  code = "NOT_SIGNED_IN";
  void sendPain("asha", { area: "knee", urgent: false, source: "set" }, null);
  void sendPain("asha", { area: "knee", urgent: true, source: "set" }, "w5");
  await wait();
  expect([left(), hasDropped()]).toEqual([[REPORTS, STOPPED], false]);
});
