import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as test } from "@/app/api/v1/lab/dictate/route";
import { POST as parse } from "@/app/api/v1/logs/parse/route";
import { GET as home } from "@/app/api/v1/home/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { POST as decision } from "@/app/api/v1/workouts/[id]/decision/route";
import { GET as workout } from "@/app/api/v1/workouts/[id]/route";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { ErrorBody } from "@/contracts/errors";
import { type DictateTest, type LogDraft, NOTE_BYTES } from "@/contracts/logs";
import { fakeDictate } from "@/adapters/sarvam/fake";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { lines, ORIGIN, post, setUpServer } from "./setup";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const params = (id = "") => ({ params: Promise.resolve({ id }) });
async function person() {
  const invite = `maaya_invite=${seal({ inv: inviteMark() })}`;
  const response = await enter(post("/api/v1/session", { persona: "sample_beginner" }, { cookie: invite }), params());
  const session = response.headers.get("set-cookie")!.split(";")[0]!;
  const get = (handler: typeof home, id = "") => handler(new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie: session } }), params(id));
  const { next } = (await (await get(home)).json()) as HomeView;
  return { session, invite, id: next!.id, view: async () => (await (await get(workout, next!.id)).json()) as WorkoutView };
}
const note = (id: string, cookie: string | null, { type = "audio/webm;codecs=opus", body = new Uint8Array([1, 2]) as BodyInit, address = "203.0.113.1" } = {}) =>
  new Request(`${ORIGIN}/api/v1/logs/parse?workout=${id}`, { method: "POST", headers: { origin: ORIGIN, "content-type": type, "x-real-ip": address, ...(cookie && { cookie }) }, body });
const code = async (response: Response) => ((await response.json()) as ErrorBody).error.code;

it("gives a draft and saves nothing, not even in the log of the server", async () => {
  const { session, id, view } = await person();
  const before = await view();
  const response = await parse(note(id, session), params());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const draft = (await response.json()) as LogDraft;
  expect(draft.entries.map(({ exerciseId, sets }) => [exerciseId, sets.map(({ reps }) => reps)])).toEqual([["push_up", [10, 8]], ["squat", [12]]]);
  expect(draft.felt).toBe("hard");
  expect(await view()).toEqual(before);
  expect(JSON.stringify(lines())).not.toMatch(/push-ups|squats|hard/i);
  expect(lines().at(-2)).toMatchObject({ route: "/api/v1/logs/parse", status: 200 });
});

it("refuses strangers, other people's and closed workouts before anything is heard", async () => {
  const listen = vi.spyOn(fakeDictate, "listen");
  const [one, two] = [await person(), await person()];
  expect(await code(await parse(note(one.id, null), params()))).toBe("NOT_SIGNED_IN");
  expect(await code(await parse(note(one.id, two.session), params()))).toBe("NOT_FOUND");
  expect(await code(await parse(note(randomUUID(), one.session), params()))).toBe("NOT_FOUND");
  expect((await decision(post("/x", { action: "skip" }, { cookie: one.session }), params(one.id))).ok).toBe(true);
  expect(await code(await parse(note(one.id, one.session), params()))).toBe("WORKOUT_CLOSED");
  expect(listen).not.toHaveBeenCalled();
});

it("takes only sound, not nothing, and at most 4 MB", async () => {
  const listen = vi.spyOn(fakeDictate, "listen");
  const { id, session } = await person();
  for (const type of ["application/json", "video/webm", "audio/flac", "multipart/form-data"]) {
    expect(await code(await parse(note(id, session, { type }), params())), type).toBe("UNSUPPORTED_MEDIA");
  }
  expect(await code(await parse(note(id, session, { body: "" }), params()))).toBe("UNSUPPORTED_MEDIA");
  expect(await code(await parse(note(id, session, { body: new Uint8Array(NOTE_BYTES + 1) }), params()))).toBe("TOO_LARGE");
  expect(listen).not.toHaveBeenCalled();
  expect((await parse(note(id, session, { body: new Uint8Array(NOTE_BYTES) }), params())).status).toBe(200);
});

it("stops one person after 30 notes a day, and not the others", async () => {
  const [one, two] = [await person(), await person()];
  for (let i = 0; i < 30; i++) expect((await parse(note(one.id, one.session), params())).status).toBe(200);
  expect(await code(await parse(note(one.id, one.session), params()))).toBe("RATE_LIMITED");
  expect((await parse(note(two.id, two.session), params())).status).toBe(200);
});

it("stops one address after 150 notes a day, and not the others", async () => {
  const address = "203.0.113.20";
  for (let i = 0; i < 5; i++) {
    const { id, session } = await person();
    for (let j = 0; j < 30; j++) expect((await parse(note(id, session, { address }), params())).status).toBe(200);
  }
  const { id, session } = await person();
  expect(await code(await parse(note(id, session, { address }), params()))).toBe("RATE_LIMITED");
  expect((await parse(note(id, session, { address: "203.0.113.21" }), params())).status).toBe(200);
});

it("the test page gets what was heard too, but only with the lab open and an invite", async () => {
  const { id, session, invite } = await person();
  const both = `${session}; ${invite}`;
  expect(await code(await test(note(id, both), params()))).toBe("NOT_FOUND");
  vi.stubEnv("LAB_ENABLED", "1");
  vi.resetModules();
  const lab = (await import("@/app/api/v1/lab/dictate/route")).POST;
  expect(await code(await lab(note(id, session), params()))).toBe("NOT_FOUND");
  const reply = await lab(note(id, both), params());
  expect(reply.status).toBe(200);
  expect(((await reply.json()) as DictateTest).heard.transcript).toContain("Push-ups");
});
