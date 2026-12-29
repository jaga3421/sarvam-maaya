import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as consents } from "@/app/api/v1/consents/route";
import { GET as home } from "@/app/api/v1/home/route";
import { GET as live } from "@/app/api/v1/live/route";
import { POST as pain } from "@/app/api/v1/pain/route";
import { GET as readProfile, PUT as saveProfile } from "@/app/api/v1/profile/route";
import { POST as askToken, PUT as keep } from "@/app/api/v1/session/guest/route";
import { POST as tour } from "@/app/api/v1/tour/route";
import { DELETE as leave, POST as enter, PUT as replace } from "@/app/api/v1/session/route";
import { POST as decision } from "@/app/api/v1/workouts/[id]/decision/route";
import { POST as log } from "@/app/api/v1/workouts/[id]/log/route";
import { GET as workout } from "@/app/api/v1/workouts/[id]/route";
import { POST as sets } from "@/app/api/v1/workouts/[id]/sets/route";
import { DELETE as takeBack } from "@/app/api/v1/workouts/[id]/sets/[setId]/route";
import { POST as start } from "@/app/api/v1/workouts/[id]/start/route";
import { POST as type } from "@/app/api/v1/workouts/[id]/type/route";
import type { HomeView, LiveView, WorkoutView } from "@/contracts/calls";
import type { Profile, SetResult } from "@/domain/types";
import { seal } from "@/server/cookies";
import { getStores } from "@/server/container";
import { inviteMark } from "@/server/invite";
import { getActor } from "@/server/session";
import { inToday } from "@/services/daily";
import { profileOf } from "../domain/build";
import { lines, ORIGIN, post, setUpServer } from "./setup";

// Next.js allows after() only inside a real request. tests/routes/ring.test.ts checks what runs in it.
vi.mock("next/server", () => ({ after: () => {} }));

// 9 AM in India, so that the sample workout is still ahead today.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
interface Reply { status: number; body: any; cookie: string | null }

/** Calls a route with a cookie. Without a body it is a read. */
async function call(handler: Handler, cookie: string, { id = "", body, method }: { id?: string; body?: unknown; method?: string } = {}): Promise<Reply> {
  const headers = { cookie };
  const request = body === undefined && !method
    ? new Request(`${ORIGIN}/api/v1/x`, { headers })
    : new Request(post("/api/v1/x", body ?? {}, headers), { method: method ?? "POST" });
  const response = await handler(request, { params: Promise.resolve({ id }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, cookie: response.headers.get("set-cookie") };
}
const invited = () => `maaya_invite=${seal({ inv: inviteMark() })}`;
const signIn = async (persona = "sample_beginner"): Promise<string> =>
  (await call(enter, invited(), { body: { persona } })).cookie!.split(";")[0]!;
const homeOf = async (cookie: string): Promise<HomeView> => (await call(home, cookie)).body;
const outcome = ({ status, body }: Reply) => [status, body.error?.code];
const withoutIds = ({ injuries, ...profile }: Profile) =>
  ({ ...profile, injuries: injuries.map(({ area, since, cleared, source }) => ({ area, since, cleared, source })) });

const setOf = (workoutId: string) => ({
  id: randomUUID(), workoutId, exerciseId: "push_up", variant: "knee", source: "simulated", reps: 10,
  startedAt: "2026-12-26T03:20:00.000Z", endedAt: "2026-12-26T03:21:00.000Z", faultyReps: {},
  perRep: Array.from({ length: 10 }, (_, index) => ({ index, angles: {}, faults: index < 1 ? ["pushup.shallow"] : [] })),
});
const LOG = { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 10 }] }], source: "typed" };
const KNEE = { area: "knee", urgent: false, source: "log" };

describe("a document that is full", () => {
  /** Sets of the open workout of today, which nothing may shorten away. */
  const fill = async (cookie: string, id: string) => {
    const { userId } = await getActor(new Request(ORIGIN, { headers: { cookie } }));
    const { store } = getStores();
    const kept = { ...setOf(id), startedAt: "2026-12-26T03:20:00.000Z", perRep: [], faultyReps: {} } as unknown as SetResult;
    await store.update({ kind: "user", userId }, (doc) => ({
      doc: { ...doc, sets: [...doc.sets, ...Array.from({ length: 1_300 }, () => ({ ...kept, id: randomUUID() }))] }, result: null }));
    return async () => Buffer.byteLength(JSON.stringify(await store.read({ kind: "user", userId })));
  };
  it("takes a pain report and a stop, still opens, and refuses another set", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    expect((await call(start, cookie, { id, body: { virtualPt: false } })).status).toBe(200);
    const size = await fill(cookie, id);
    expect(await size()).toBeGreaterThan(350_000);
    // The first one still fits, because old details make room for it.
    expect((await call(sets, cookie, { id, body: setOf(id) })).status).toBe(200);
    // How many more fit depends on how much history there was to clear away.
    let last: unknown[] = [];
    for (let i = 0; i < 60 && last[0] !== 413; i++) last = outcome(await call(sets, cookie, { id, body: setOf(id) }));
    expect(last).toEqual([413, "TOO_LARGE"]);
    expect((await call(home, cookie)).status).toBe(200);
    for (const area of ["neck", "shoulder", "elbow", "wrist", "back", "hip", "knee", "ankle"]) {
      expect((await call(pain, cookie, { body: { ...KNEE, area } })).status, area).toBe(200);
    }
    expect((await call(pain, cookie, { body: { ...KNEE, urgent: true } })).status).toBe(200);
    expect((await homeOf(cookie)).restUntil).not.toBeNull();
    expect((await call(decision, cookie, { id, body: { action: "stop", restFrom: "2026-12-26T03:30:00.000Z" } })).status).toBe(200);
    expect((await call(home, cookie)).status).toBe(200);
  });
  it("is not filled by the angles of one rep: at most 8", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    const withAngles = (count: number) => {
      const set = setOf(id);
      const angles = Object.fromEntries(Array.from({ length: count }, (_, i) => [`joint_${i}`, 90]));
      return { ...set, perRep: set.perRep.map((rep) => ({ ...rep, angles })) };
    };
    expect(outcome(await call(sets, cookie, { id, body: withAngles(9) }))).toEqual([400, "INVALID_INPUT"]);
    expect((await call(sets, cookie, { id, body: withAngles(8) })).status).toBe(200);
  });
});

describe("session", () => {
  it("needs the invite", async () => {
    expect(outcome(await call(enter, "", { body: { persona: "fresh_start" } }))).toEqual([403, "FORBIDDEN"]);
    expect(outcome(await call(enter, invited(), { body: { persona: "somebody" } }))).toEqual([400, "INVALID_INPUT"]);
  });
  it("makes at most 200 new people a day for one address", async () => {
    const start = (address: string) => enter(
      new Request(post("/api/v1/session", { persona: "fresh_start" }, { cookie: invited(), "x-real-ip": address })), { params: Promise.resolve({}) });
    for (let i = 0; i < 200; i++) expect((await start("203.0.113.50")).status).toBe(201);
    const refused = await start("203.0.113.50");
    expect([refused.status, (await refused.json()).error.message]).toEqual([429, "Too many tries. Try again tomorrow."]);
    expect((await start("203.0.113.51")).status).toBe(201);
  });
  it("makes at most 1,000 new people a day for the whole app, and a full address uses up none of them", async () => {
    const { rate } = getStores();
    const start = (address: string) => enter(
      new Request(post("/api/v1/session", { persona: "fresh_start" }, { cookie: invited(), "x-real-ip": address })), { params: Promise.resolve({}) });
    const before = await rate.count("sessions", inToday("app"));
    // The test above has filled this address.
    expect((await start("203.0.113.50")).status).toBe(429);
    expect(await rate.count("sessions", inToday("app"))).toBe(before);
    for (let i = before; i < 999; i++) await rate.hit("sessions", inToday("app"), 86_400);
    expect((await start("203.0.113.52")).status).toBe(201);
    const refused = await start("203.0.113.53");
    expect([refused.status, (await refused.json()).error.message]).toEqual([429, "Too many tries. Try again tomorrow."]);
    for (let i = 0; i < 1_001 - before; i++) await rate.undo("sessions", inToday("app"));
  });
  it("sets a cookie and says where to go", async () => {
    const reply = await call(enter, invited(), { body: { persona: "fresh_start" } });
    expect([reply.status, reply.body]).toEqual([201, { next: "/app/onboarding" }]);
    expect(reply.cookie).toMatch(/^maaya_session=[\w-]+\.[\w-]+; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax$/);
    expect((await call(enter, invited(), { body: { persona: "not_a_beginner" } })).body).toEqual({ next: "/app/home" });
  });
  it("ends, also twice", async () => {
    const cookie = await signIn();
    for (const sent of [cookie, ""]) {
      const reply = await call(leave, sent, { method: "DELETE" });
      expect(reply.status).toBe(204);
      expect(reply.cookie).toContain("maaya_session=; Path=/; Max-Age=0");
    }
  });
});

describe("every route", () => {
  const routes: [string, Handler, unknown?][] = [
    ["home", home], ["live", live], ["profile", readProfile], ["workout", workout],
    ["decision", decision, { action: "confirm" }], ["type", type, { type: "yoga" }], ["start", start, { virtualPt: true }],
    ["sets", sets, setOf(randomUUID())], ["log", log, LOG], ["consents", consents, { kind: "calls", granted: true }], ["pain", pain, KNEE],
    ["profile save", saveProfile, withoutIds(profileOf())],
  ];
  const method = (name: string) => (name === "profile save" ? "PUT" : undefined);

  it.each(routes)("%s needs a session of someone who exists", async (name, handler, body) => {
    const gone = `maaya_session=${seal({ uid: randomUUID() })}`;
    for (const cookie of ["", gone, "maaya_session=a.b"]) {
      expect(outcome(await call(handler, cookie, { body, method: method(name), id: "x" }))).toEqual([401, "NOT_SIGNED_IN"]);
    }
  });
  it.each(routes.filter(([, , body]) => body))("%s refuses an unknown key", async (name, handler, body) => {
    const cookie = await signIn();
    expect(outcome(await call(handler, cookie, { body: { ...(body as object), admin: true }, method: method(name), id: "x" }))).toEqual([400, "INVALID_INPUT"]);
  });
  it.each(routes.filter(([name]) => ["workout", "decision", "type", "start", "sets", "log"].includes(name)))(
    "%s does not know another person's workout", async (_, handler, body) => {
      const [one, two] = [await signIn(), await signIn()];
      const id = (await homeOf(two)).next!.id;
      const sent = body && "workoutId" in (body as object) ? setOf(id) : body;
      expect(outcome(await call(handler, one, { id, body: sent }))).toEqual([404, "NOT_FOUND"]);
    });
});

describe("a day", () => {
  it("moves, starts, records and logs a workout, and each repeat gives the same", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    const twice = async (handler: Handler, body: unknown) => {
      const first = await call(handler, cookie, { id, body });
      expect(first.status).toBe(200);
      expect(await call(handler, cookie, { id, body })).toEqual(first);
      return first.body;
    };
    expect((await twice(consents, { kind: "calls", granted: true })).consents.calls.granted).toBe(true);
    expect(await twice(decision, { action: "move", to: { day: "today", time: "16:00" } })).toMatchObject({ when: "today at 4:00 PM", state: "confirmed" });
    expect(await twice(start, { virtualPt: true })).toMatchObject({ state: "in_progress", virtualPt: true });
    expect(await twice(type, { type: "calisthenics" })).toMatchObject({ type: "calisthenics" });
    expect(await twice(sets, setOf(id))).toMatchObject({ mistake: { state: "improving" } });
    expect((await call(live, cookie)).body).toMatchObject({ show: "workout", workout: { id, sets: [{ reps: 10 }] } });
    const saved = await twice(log, LOG);
    expect(saved.home.streak).toEqual({ current: 6, best: 6 });
    expect(saved.postCallId).toEqual(expect.any(String));
    expect(((await call(workout, cookie, { id })).body as WorkoutView).state).toBe("done");
    expect(outcome(await call(decision, cookie, { id, body: { action: "skip" } }))).toEqual([409, "WORKOUT_CLOSED"]);
    expect(outcome(await call(type, cookie, { id, body: { type: "yoga" } }))).toEqual([409, "WORKOUT_CLOSED"]);
    expect(outcome(await call(start, cookie, { id, body: { virtualPt: true } }))).toEqual([409, "WORKOUT_CLOSED"]);
    expect(outcome(await call(sets, cookie, { id, body: setOf(id) }))).toEqual([409, "WORKOUT_CLOSED"]);
  });
  it("stop closes a started workout, and a full urgent report still counts after it", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    await call(start, cookie, { id, body: { virtualPt: true } });
    const stopped = await call(decision, cookie, { id, body: { action: "stop" } });
    expect([stopped.status, stopped.body.state]).toEqual([200, "skipped"]);
    expect(JSON.stringify(stopped.body)).not.toContain("pain");
    expect(await call(decision, cookie, { id, body: { action: "stop" } })).toEqual(stopped);
    expect((await call(live, cookie)).body).toMatchObject({ workout: null, restUntil: null });
    expect(outcome(await call(decision, cookie, { id: "unknown", body: { action: "stop" } }))).toEqual([404, "NOT_FOUND"]);

    const injuries = async () => ((await call(readProfile, cookie)).body.profile as Profile).injuries;
    const before = await injuries();
    await call(pain, cookie, { body: { area: "other", urgent: true, source: "set" } });
    expect((await homeOf(cookie)).restUntil).toMatch(/^tomorrow at /);
    expect((await injuries()).length).toBe(before.length + 1);
    // The other way round, the stop changes nothing.
    const rested = await homeOf(cookie);
    expect((await call(decision, cookie, { id, body: { action: "stop" } })).body.home).toEqual(rested);
    expect(((await call(workout, cookie, { id })).body as WorkoutView).reason).toBe("user_skipped");
  });
  it("a workout with sets is still there the next morning, is asked about, and can be confirmed once", async () => {
    const cookie = await signIn();
    const before = await homeOf(cookie);
    const { id } = before.next!;
    expect(before.toConfirm).toBeNull();
    const typed = { ...setOf(id), source: "typed", perRep: [] };
    for (let time = 0; time < 2; time++) expect((await call(sets, cookie, { id, body: typed })).status).toBe(200);
    expect(((await call(workout, cookie, { id })).body as WorkoutView).sets).toHaveLength(1);

    vi.setSystemTime(new Date("2026-12-27T02:30:00.000Z"));
    const morning = await homeOf(cookie);
    expect(morning.toConfirm).toEqual({ id, hasSets: true });
    expect(morning.streak.current).toBe(before.streak.current + 1);
    const { toConfirm } = (await call(live, cookie)).body as LiveView;
    expect(toConfirm).toMatchObject({ id, state: "done", sets: [{ id: typed.id, reps: 10 }] });
    const saved = await call(log, cookie, { id, body: { ...LOG, felt: "hard" } });
    expect(saved.body).toMatchObject({ postCallId: null, log: { felt: "hard", entries: LOG.entries }, home: { toConfirm: null, streak: morning.streak } });
    expect((await call(log, cookie, { id, body: LOG })).body.log.felt).toBe("hard");
  });
  it("sets that never arrived can be confirmed the next morning too, but not a day later", async () => {
    const [cookie, late] = [await signIn(), await signIn()];
    const before = await homeOf(cookie);
    const { id } = before.next!;
    const { id: lateId } = (await homeOf(late)).next!;
    vi.setSystemTime(new Date("2026-12-27T02:30:00.000Z"));
    expect((await homeOf(cookie)).toConfirm).toEqual({ id, hasSets: false });
    const saved = await call(log, cookie, { id, body: LOG });
    expect(saved.body.home).toMatchObject({ toConfirm: null, streak: { current: before.streak.current + 1 } });
    vi.setSystemTime(new Date("2026-12-28T02:30:00.000Z"));
    expect((await homeOf(late)).toConfirm?.id).not.toBe(lateId);
    expect(outcome(await call(log, late, { id: lateId, body: LOG }))).toEqual([409, "WORKOUT_CLOSED"]);
  });
  it("a typed set can be taken back, and twice is no error", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    const typed = { ...setOf(id), source: "typed", perRep: [] };
    await call(sets, cookie, { id, body: typed });
    const remove = async () => {
      const request = new Request(`${ORIGIN}/api/v1/x`, { method: "DELETE", headers: { cookie, origin: ORIGIN } });
      const response = await takeBack(request, { params: Promise.resolve({ id, setId: typed.id }) });
      return [response.status, ((await response.json()) as WorkoutView).sets];
    };
    expect(await remove()).toEqual([200, []]);
    expect(await remove()).toEqual([200, []]);
  });
  it("a stop with a rest starts 24 hours from the report, names no cause, and nothing starts or moves inside them", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    await call(start, cookie, { id, body: { virtualPt: true } });
    vi.setSystemTime(new Date("2026-12-26T05:30:00.000Z"));
    const stopped = await call(decision, cookie, { id, body: { action: "stop", restFrom: "2026-12-26T03:30:00.000Z" } });
    expect([stopped.status, stopped.body.state]).toEqual([200, "skipped"]);
    const rested = await homeOf(cookie);
    expect(rested.restUntil).toBe("tomorrow at 9:00 AM");
    const { injuries } = (await call(readProfile, cookie)).body.profile as Profile;
    expect(injuries.some(({ area }) => area === "other")).toBe(false);
    // Again, and with a time that cannot be: the rest stays, or is counted from now at the latest.
    await call(decision, cookie, { id, body: { action: "stop", restFrom: "2026-12-26T03:30:00.000Z" } });
    expect((await homeOf(cookie)).restUntil).toBe(rested.restUntil);

    const { next } = rested;
    const refused = await call(decision, cookie, { id: next!.id, body: { action: "move", to: { inMinutes: 60 } } });
    expect(outcome(refused)).toEqual([409, "RESTING"]);
    expect(refused.body.error).toMatchObject({ retryable: false, details: { until: "tomorrow at 9:00 AM" } });
    await call(decision, cookie, { id, body: { action: "stop", restFrom: "2027-01-26T03:30:00.000Z" } });
    expect((await homeOf(cookie)).restUntil).toBe("tomorrow at 11:00 AM");
  });
  it("a report that arrives late counts from its own time, and a time that is no time is refused", async () => {
    const cookie = await signIn();
    vi.setSystemTime(new Date("2026-12-27T01:30:00.000Z"));
    await call(pain, cookie, { body: { area: "knee", urgent: true, source: "log", at: "2026-12-26T03:30:00.000Z" } });
    expect((await homeOf(cookie)).restUntil).toBe("today at 9:00 AM");
    const { injuries } = (await call(readProfile, cookie)).body.profile as Profile;
    expect(injuries.find(({ area }) => area === "knee")).toMatchObject({ since: "2026-12-26" });
    expect(outcome(await call(pain, cookie, { body: { area: "knee", urgent: true, source: "log", at: "yesterday" } }))).toEqual([400, "INVALID_INPUT"]);
  });
  it("does not start, count or log a workout of a later day", async () => {
    const cookie = await signIn();
    const before = await homeOf(cookie);
    const { id } = before.upcoming[0]!;
    for (const [handler, body] of [[start, { virtualPt: true }], [sets, setOf(id)], [log, LOG]] as const) {
      expect(outcome(await call(handler, cookie, { id, body }))).toEqual([400, "INVALID_INPUT"]);
    }
    expect(await homeOf(cookie)).toEqual(before);
    vi.setSystemTime(new Date(`${before.upcoming[0]!.date}T00:00:00+05:30`));
    expect((await call(start, cookie, { id, body: { virtualPt: true } })).status).toBe(200);
  });
  it("explains a time that cannot be", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    const past = await call(decision, cookie, { id, body: { action: "move", to: { day: "today", time: "04:00" } } });
    expect(past.status).toBe(422);
    expect(past.body.error).toMatchObject({ code: "TIME_PAST", details: { suggestion: "today at 4:00 PM" } });
    expect(outcome(await call(decision, cookie, { id, body: { action: "move", to: { inMinutes: 2000 } } }))).toEqual([422, "TIME_RANGE"]);
  });
  it("pain reported in settings outlives a save with the older profile, and only \"it feels fine\" brings the moves back", async () => {
    const cookie = await signIn();
    const older = withoutIds((await call(readProfile, cookie)).body.profile);
    const moves = async () => {
      const { next, upcoming } = await homeOf(cookie);
      return [next!, ...upcoming].flatMap((workout) => workout.moves.map(({ name }) => name));
    };
    expect(await moves()).toContain("Squat");
    await call(pain, cookie, { body: { area: "knee", urgent: false, source: "setup" } });
    const { injuries } = (await call(readProfile, cookie)).body.profile as Profile;
    expect(injuries.filter(({ cleared }) => !cleared)).toMatchObject([{ area: "knee", source: "setup" }]);
    for (const body of [older, { ...older, displayName: "Meera" }]) {
      const saved = await call(saveProfile, cookie, { method: "PUT", body });
      expect((saved.body.profile as Profile).injuries).toEqual(injuries);
      expect(await moves()).not.toContain("Squat");
    }
    const fine = { ...older, injuries: withoutIds({ ...older, injuries } as Profile).injuries.map((injury) => ({ ...injury, cleared: true })) };
    await call(saveProfile, cookie, { method: "PUT", body: fine });
    expect(await moves()).toContain("Squat");
  });
  it("takes a profile, names wrong fields, and needs one for the dashboard", async () => {
    const cookie = await signIn("fresh_start");
    expect(outcome(await call(home, cookie))).toEqual([409, "PROFILE_NEEDED"]);
    expect(outcome(await call(pain, cookie, { body: KNEE }))).toEqual([409, "PROFILE_NEEDED"]);
    const profile = withoutIds(profileOf());
    const wrong = await call(saveProfile, cookie, { method: "PUT", body: { ...profile, weeklyGoal: 7 } });
    expect(wrong.body.error).toMatchObject({ code: "INVALID_INPUT", details: { fields: ["weeklyGoal"] } });
    const saved = await call(saveProfile, cookie, { method: "PUT", body: profile });
    expect(saved.status).toBe(200);
    expect(await call(saveProfile, cookie, { method: "PUT", body: profile })).toEqual(saved);
    expect((await call(readProfile, cookie)).body).toMatchObject({ kind: "fresh", profile: { displayName: "Asha" } });
  });
  it("refuses a date of birth under 18 by its name", async () => {
    const cookie = await signIn("fresh_start");
    const wrong = await call(saveProfile, cookie, { method: "PUT", body: { ...withoutIds(profileOf()), bornOn: "2010-01-01" } });
    expect(wrong).toMatchObject({ status: 400, body: { error: { code: "INVALID_INPUT", details: { fields: ["bornOn"] } } } });
  });
  it("remembers the tour, for somebody with a profile", async () => {
    expect((await call(tour, "", { method: "POST" })).status).toBe(401);
    expect(outcome(await call(tour, await signIn("fresh_start"), { method: "POST" }))).toEqual([409, "PROFILE_NEEDED"]);
    const cookie = await signIn();
    for (let i = 0; i < 2; i++) expect(await call(tour, cookie, { method: "POST" })).toMatchObject({ status: 204, body: null });
    expect((await homeOf(cookie)).tourSeen).toBe(true);
  });
  it("rests after an urgent report", async () => {
    const cookie = await signIn();
    const reply = await call(pain, cookie, { body: { ...KNEE, area: "other", urgent: true } });
    expect(reply.body).toMatchObject({ urgent: true, text: expect.stringContaining("dial 112") });
    expect(reply.body.home.next.when).not.toContain("today");
  });
  it("logs no body, cookie or workout ID", async () => {
    const cookie = await signIn();
    const { id } = (await homeOf(cookie)).next!;
    await call(log, cookie, { id, body: { ...LOG, note: "private words" } });
    expect(lines().at(-1)).toMatchObject({ route: "/api/v1/workouts/{id}/log", status: 200 });
    expect(JSON.stringify(lines())).not.toMatch(new RegExp(`private words|${id}|${cookie.slice(14)}`));
  });
});

describe("without accounts", () => {
  const tokens = { accessToken: "a.b.c", refreshToken: "r" };

  it("nobody gets in with tokens, and the guest who is there stays", async () => {
    expect(outcome(await call(enter, invited(), { body: tokens }))).toEqual([403, "FORBIDDEN"]);
    const guest = await signIn();
    expect(outcome(await call(enter, guest, { body: tokens }))).toEqual([403, "FORBIDDEN"]);
    expect(outcome(await call(replace, guest, { body: tokens, method: "PUT" }))).toEqual([403, "FORBIDDEN"]);
    expect((await homeOf(guest)).displayName).toBe("Asha");
    expect(JSON.stringify(lines())).not.toContain(tokens.accessToken);
  });

  it("a guest cannot turn into an account", async () => {
    const guest = await signIn("fresh_start");
    expect(outcome(await call(askToken, guest, { body: {} }))).toEqual([403, "FORBIDDEN"]);
    expect(outcome(await call(keep, guest, { body: {}, method: "PUT" }))).toEqual([403, "FORBIDDEN"]);
  });

  it("only a made-up person is marked as demo data", async () => {
    const fresh = await signIn("fresh_start");
    expect((await call(saveProfile, fresh, { body: profileOf(), method: "PUT" })).status).toBe(200);
    expect((await homeOf(fresh)).demo).toBe(false);
    expect((await homeOf(await signIn())).demo).toBe(true);
  });
});
