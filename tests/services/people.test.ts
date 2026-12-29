import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryUserStore } from "@/adapters/memory/stores";
import type { ProfileInput } from "@/contracts/profile";
import { makeRoom } from "@/domain/shorten";
import { addMinutes } from "@/domain/time";
import type { Id, PersonaId, Profile, SetResult, UserDoc } from "@/domain/types";
import { buildPersona } from "@/dummy/personas";
import type { Actor, UserStore } from "@/ports/store";
import type { Deps } from "@/services/deps";
import { getHome, getLive, getWorkout } from "@/services/home";
import { report } from "@/services/pain";
import { getProfile, saveProfile, setConsent, tourSeen } from "@/services/profile";
import { startSession } from "@/services/session";
import { changeType, confirmLog, decide, recordSet, start } from "@/services/workouts";
import { profileOf } from "../domain/build";

const MORNING = "2026-12-26T03:30:00.000Z";   // 9 AM in India
let now: string;
let store: UserStore;
let deps: Deps;
beforeEach(() => {
  now = MORNING;
  store = memoryUserStore();
  deps = { store, clock: () => now, ids: () => randomUUID(), people: buildPersona, push: { send: async () => 201 }, appOrigin: "https://maaya.test" };
});

async function enter(persona: PersonaId = "sample_beginner"): Promise<Actor> {
  return { kind: "user", userId: (await startSession(deps, persona)).userId };
}
const read = async (actor: Actor): Promise<UserDoc> => (await store.read(actor))!;
const edit = (actor: Actor, change: (doc: UserDoc) => UserDoc) => store.update(actor, (doc) => ({ doc: change(doc), result: null }));
const code = (work: Promise<unknown>): Promise<string> => work.then(() => "no error", (error) => error.code);
const input = (profile: Profile | null, changes: Partial<Profile> = {}): ProfileInput => {
  const { injuries, ...rest } = { ...profile!, ...changes };
  return { ...rest, injuries: injuries.map(({ area, since, cleared, source, exerciseId }) => ({ area, since, cleared, source, ...(exerciseId && { exerciseId }) })) };
};
const nextId = async (actor: Actor): Promise<Id> => (await getHome(deps, actor)).next!.id;
const log = { entries: [{ exerciseId: "push_up", variant: "knee" as const, sets: [{ reps: 10 }, { reps: 10 }] }], source: "typed" as const };
const pushUpSet = (workoutId: Id, changes: Partial<SetResult> = {}): SetResult => ({
  id: randomUUID(), workoutId, exerciseId: "push_up", variant: "knee", source: "simulated", reps: 10,
  startedAt: addMinutes(now, -2), endedAt: addMinutes(now, -1), faultyReps: {},
  perRep: Array.from({ length: 10 }, (_, index) => ({ index, angles: {}, faults: index < 1 ? ["pushup.shallow"] : [] })), ...changes });

describe("sessions", () => {
  it("send a sample person home and a fresh one to setup", async () => {
    expect((await startSession(deps, "not_a_beginner")).next).toBe("/app/home");
    expect((await startSession(deps, "fresh_start")).next).toBe("/app/onboarding");
  });
  it("give each visitor a private copy", async () => {
    const [one, two] = [await enter(), await enter()];
    const before = await getHome(deps, two);
    await decide(deps, one, { workoutId: await nextId(one), decision: { action: "skip" } });
    expect(await getHome(deps, two)).toEqual(before);
    expect((await getHome(deps, one)).streak.current).toBe(0);
  });
  it("count as signed out when the person is gone", async () => {
    const nobody: Actor = { kind: "user", userId: randomUUID() };
    expect(await code(getHome(deps, nobody))).toBe("NOT_SIGNED_IN");
    expect(await code(report(deps, nobody, { area: "knee", urgent: false, source: "log" }))).toBe("NOT_SIGNED_IN");
  });
});

describe("home", () => {
  it("shows a whole dashboard", async () => {
    const home = await getHome(deps, await enter());
    expect(home).toMatchObject({
      serverNow: MORNING, timeZone: "Asia/Kolkata", displayName: "Asha", demo: true, streak: { current: 5, best: 5 },
      insight: { text: "Work on push-up depth: 3 of 10 reps last time.", trend: "open" }, activeCall: null, pushReady: false, callsConsent: false });
    expect(home.next).toMatchObject({ when: "today at 7:00 PM", state: "planned", type: "calisthenics" });
    expect(home.next?.moves).toEqual([
      { name: "Knee push-up", target: "2 × 10" }, { name: "Squat", target: "2 × 8" },
      { name: "Glute bridge", target: "2 × 10" }, { name: "Plank", target: "2 × 15 s" }]);
    expect(home.upcoming.length).toBeGreaterThan(3);
    expect(home.week.days.map((day) => day.mark)).toEqual(["done", "rest", "done", "done", "done", "planned", "planned"]);
    expect(home.week).toMatchObject({ done: 4, goal: 6 });
  });
  it("saves nothing when nothing changed, and catches up when time has passed", async () => {
    const actor = await enter();
    await getHome(deps, actor);
    expect((await read(actor)).version).toBe(1);
    now = "2026-12-27T03:30:00.000Z";
    expect((await getHome(deps, actor)).streak).toEqual({ current: 0, best: 5 });
    expect((await read(actor)).version).toBe(2);
  });
  it("needs a profile", async () => {
    const actor = await enter("fresh_start");
    expect(await code(getHome(deps, actor))).toBe("PROFILE_NEEDED");
    expect(await getProfile(deps, actor)).toEqual({ profile: null, consents: {}, kind: "fresh", devices: [] });
  });
});

describe("live", () => {
  it("shows the workout, a ringing call, a call, and nothing", async () => {
    const actor = await enter();
    expect(await getLive(deps, actor)).toMatchObject({ show: "workout", call: null, workout: { when: "today at 7:00 PM" } });
    await setConsent(deps, actor, { kind: "calls", granted: true });
    const setCall = (state: "ringing" | "in_call") => edit(actor, (doc) => ({ ...doc, calls: doc.calls.map((call, index) =>
      index === 0 ? { ...call, state, ringingAt: now, answeredAt: now } : call) }));
    await setCall("ringing");
    expect(await getLive(deps, actor)).toMatchObject({ show: "incoming", call: { state: "ringing", ringEndsAt: "2026-12-26T03:31:00.000Z" } });
    expect((await getHome(deps, actor)).activeCall?.state).toBe("ringing");
    await setCall("in_call");
    expect((await getLive(deps, actor)).show).toBe("call");
    const other = await enter();
    await decide(deps, other, { workoutId: await nextId(other), decision: { action: "skip" } });
    expect(await getLive(deps, other)).toEqual({ show: "idle", call: null, workout: null, restUntil: null, toConfirm: null });
  });
});

describe("a workout", () => {
  it("shows moves, the focus and what was left out", async () => {
    const actor = await enter();
    const workout = await getWorkout(deps, actor, await nextId(actor));
    expect(workout.items[0]).toMatchObject({ name: "Knee push-up", formCheck: "not_yet", cue: "Chest lower, then push the floor away." });
    expect(workout.items[0].steps).toHaveLength(3);
    expect(workout.focus).toEqual({
      exerciseId: "push_up", fault: "pushup.shallow", cue: "Lower your chest until your elbows are well bent",
      point: "3 of 10 push-ups were not deep enough", state: "open", rate: 0.3,
      own: { cue: expect.stringMatching(/\p{Script=Tamil}/u), point: expect.stringMatching(/^(?=.*\b3\b)(?=.*\b10\b).*push-ups/) },
    });
    expect(workout.ownLanguage).toEqual({ code: "ta", name: "Tamil", isChecked: false });
    expect(workout.items.every(({ own, steps }) => own?.steps.length === steps.length)).toBe(true);
    expect(workout.restSeconds).toBe(60);
    expect(workout.leftOut).toEqual([{ name: "Reverse lunge", why: "For later: a harder move" }]);
    const ravi = await enter("not_a_beginner");
    const regular = await getWorkout(deps, ravi, await nextId(ravi));
    expect(regular).not.toHaveProperty("ownLanguage");
    expect(regular.items.some((item) => item.own)).toBe(false);
    expect(regular.items.every((item) => item.formCheck === "off")).toBe(true);
    expect(regular.restSeconds).toBe(90);
  });
  it("of somebody else is not found, whatever you do with it", async () => {
    const [one, two] = [await enter(), await enter()];
    const workoutId = await nextId(two);
    expect(await Promise.all([
      getWorkout(deps, one, workoutId), decide(deps, one, { workoutId, decision: { action: "skip" } }),
      changeType(deps, one, { workoutId, type: "yoga" }), start(deps, one, { workoutId, virtualPt: true }),
      recordSet(deps, one, { workoutId, set: pushUpSet(workoutId) }), confirmLog(deps, one, { workoutId, log }),
    ].map(code))).toEqual(Array(6).fill("NOT_FOUND"));
  });
  it("changes type until its first set", async () => {
    const actor = await enter();
    const workoutId = await nextId(actor);
    expect(await changeType(deps, actor, { workoutId, type: "yoga" })).toMatchObject({ type: "yoga", virtualPt: false });
    await start(deps, actor, { workoutId, virtualPt: true });
    const back = await changeType(deps, actor, { workoutId, type: "calisthenics" });
    expect(back).toMatchObject({ type: "calisthenics", state: "in_progress" });
    expect(await changeType(deps, actor, { workoutId, type: "calisthenics" })).toEqual(back);
    await recordSet(deps, actor, { workoutId, set: pushUpSet(workoutId) });
    expect(await code(changeType(deps, actor, { workoutId, type: "yoga" }))).toBe("WORKOUT_CLOSED");
  });
  it("starts once", async () => {
    const actor = await enter();
    const workoutId = await nextId(actor);
    const started = await start(deps, actor, { workoutId, virtualPt: false });
    expect(started).toMatchObject({ state: "in_progress", virtualPt: false });
    expect(await start(deps, actor, { workoutId, virtualPt: true })).toEqual(started);
  });
  it("moves, and refuses times that cannot be", async () => {
    const actor = await enter();
    const workoutId = await nextId(actor);
    const moved = await decide(deps, actor, { workoutId, decision: { action: "move", to: { day: "today", time: "16:00" } } });
    expect(moved).toMatchObject({ workoutId, when: "today at 4:00 PM", state: "confirmed", home: { next: { when: "today at 4:00 PM" } } });
    expect(moved).not.toHaveProperty("callsAt");
    const move = (to: { inMinutes: number } | { day: "today"; time: string }) => code(decide(deps, actor, { workoutId, decision: { action: "move", to } }));
    expect(await move({ inMinutes: 2 })).toBe("TIME_RANGE");
    expect(await move({ day: "today", time: "04:00" })).toBe("TIME_PAST");
  });
  it("says when the call rings after a new time, only to somebody who wants calls", async () => {
    const actor = await enter();
    const workoutId = await nextId(actor);
    await setConsent(deps, actor, { kind: "calls", granted: true });
    const { callsAt, home } = await decide(deps, actor, { workoutId, decision: { action: "move", to: { day: "tomorrow", time: "18:00" } } });
    expect(callsAt).toMatch(/^tomorrow at /);
    const call = (await read(actor)).calls.find((one) => one.workoutId === home.next!.id && one.kind === "pre_workout" && one.state === "scheduled");
    expect(call!.dueAt < home.next!.startAt).toBe(true);
  });
  it("takes a set once", async () => {
    const actor = await enter();
    const workoutId = await nextId(actor);
    const set = pushUpSet(workoutId);
    const saved = await recordSet(deps, actor, { workoutId, set });
    expect(saved).toMatchObject({ mistake: { state: "improving", latestRate: 0.1 }, workout: { state: "in_progress" } });
    expect(await recordSet(deps, actor, { workoutId, set })).toEqual(saved);
    expect(saved.workout.sets).toHaveLength(1);
    expect(await code(recordSet(deps, actor, { workoutId, set: pushUpSet(randomUUID()) }))).toBe("INVALID_INPUT");
    expect(await code(recordSet(deps, actor, { workoutId, set: pushUpSet(workoutId, { endedAt: "2026-12-25T03:29:00.000Z" }) }))).toBe("INVALID_INPUT");
  });
  it("takes a log once, and the streak goes up once", async () => {
    const actor = await enter();
    await setConsent(deps, actor, { kind: "calls", granted: true });
    const workoutId = await nextId(actor);
    const saved = await confirmLog(deps, actor, { workoutId, log });
    expect(saved.postCallId).not.toBeNull();
    expect(saved.home.streak).toEqual({ current: 6, best: 6 });
    expect(await confirmLog(deps, actor, { workoutId, log })).toEqual(saved);
    // The first one stays, and the reply says so.
    const later = { ...log, felt: "hard" as const, note: "later", entries: [{ exerciseId: "squat", sets: [{ reps: 99 }] }] };
    expect((await confirmLog(deps, actor, { workoutId, log: later })).log).toEqual(saved.log);
    expect(await code(start(deps, actor, { workoutId, virtualPt: true }))).toBe("WORKOUT_CLOSED");
  });
});

describe("consent", () => {
  it("plans calls the first time too, cancels them, and plans them again", async () => {
    const actor = await enter();
    const open = async () => (await read(actor)).calls.filter((call) => call.state === "scheduled").length;
    expect(await open()).toBe(0);
    const first = await setConsent(deps, actor, { kind: "calls", granted: true });
    const planned = await open();
    expect(planned).toBeGreaterThan(5);
    now = addMinutes(now, 1);
    expect(await setConsent(deps, actor, { kind: "calls", granted: true })).toEqual(first);
    expect(await open()).toBe(planned);
    await setConsent(deps, actor, { kind: "calls", granted: false });
    expect(await open()).toBe(0);
    await setConsent(deps, actor, { kind: "calls", granted: true });
    expect(await open()).toBe(planned);
  });
  it("to the camera touches no call", async () => {
    const actor = await enter();
    expect(await setConsent(deps, actor, { kind: "camera", granted: true })).toEqual({ consents: { camera: { granted: true, at: MORNING } } });
    expect((await read(actor)).calls).toEqual([]);
  });
});

describe("profile", () => {
  it("finishes setup with a plan, and saving it again changes nothing", async () => {
    const actor = await enter("fresh_start");
    const profile = input(profileOf());
    const saved = await saveProfile(deps, actor, profile);
    expect(saved.home.next).toMatchObject({ when: "today at 7:00 PM" });
    const { version: _, ...before } = await read(actor);
    expect(await saveProfile(deps, actor, profile)).toEqual(saved);
    expect(await read(actor)).toMatchObject(before);
  });
  it("applies a new rest day and a new time", async () => {
    const actor = await enter();
    const { profile } = await getProfile(deps, actor);
    const { home } = await saveProfile(deps, actor, input(profile, { workoutTime: "20:00", restDays: [1], weeklyGoal: 4 }));
    expect(home.next?.when).toBe("today at 8:00 PM");
    expect(home.upcoming.map((item) => item.date)).not.toContain("2026-12-28");
  });
  const FACTS = {
    bornOn: "1999-05-04", units: { height: "ft", weight: "lb" }, callAfterMinutes: 90, handsFree: true, tourSeen: true,
  } as const;
  it("keeps the newer facts when an older page saves without them, and takes changed ones", async () => {
    const actor = await enter("fresh_start");
    const older = input(profileOf());
    expect((await saveProfile(deps, actor, { ...older, ...FACTS })).profile).toMatchObject(FACTS);
    expect((await saveProfile(deps, actor, older)).profile).toMatchObject(FACTS);
    expect((await getProfile(deps, actor)).profile).toMatchObject(FACTS);
    expect((await saveProfile(deps, actor, { ...older, handsFree: false })).profile).toMatchObject({ ...FACTS, handsFree: false });
    const doc = await read(actor);
    expect(makeRoom({ ...doc }, doc, now, true, 1).profile).toEqual(doc.profile);
  });
  it("reads where somebody lives from an older profile, and does not keep it with the next save", async () => {
    const actor = await enter();
    await edit(actor, (doc) => ({ ...doc, profile: { ...doc.profile!, place: "Madurai" } }));
    const { profile } = await getProfile(deps, actor);
    expect((await saveProfile(deps, actor, input(profile))).profile).not.toHaveProperty("place");
    expect((await read(actor)).profile).not.toHaveProperty("place");
  });
  it("adds none of the newer facts to an older profile", async () => {
    const actor = await enter();
    await edit(actor, (doc) => {
      const { bornOn: _, callAfterMinutes: __, ...older } = doc.profile!;
      return { ...doc, profile: older };
    });
    const { profile } = await getProfile(deps, actor);
    const saved = (await saveProfile(deps, actor, input(profile))).profile;
    for (const key of Object.keys(FACTS)) expect(saved).not.toHaveProperty(key);
  });
  it("refuses a date of birth under 18, in the future or before 1900, by the day of the person", async () => {
    const actor = await enter("fresh_start");
    const born = (bornOn: string) => saveProfile(deps, actor, input(profileOf({ bornOn })));
    for (const day of ["2008-12-27", "2030-01-01", "1899-12-31"]) {
      await expect(born(day)).rejects.toMatchObject({ code: "INVALID_INPUT", details: { fields: ["bornOn"] } });
    }
    expect((await read(actor)).profile).toBeNull();
    expect((await born("2008-12-26")).profile.bornOn).toBe("2008-12-26");
  });
  it("remembers that the tour was seen", async () => {
    const actor = await enter();
    expect((await getHome(deps, actor)).tourSeen).toBe(false);
    await tourSeen(deps, actor);
    const doc = await read(actor);
    expect((await getHome(deps, actor)).tourSeen).toBe(true);
    await tourSeen(deps, actor);
    expect(await read(actor)).toEqual(doc);
  });
  it("keeps injury IDs, and an injury that was reported while the form was open", async () => {
    const actor = await enter();
    const { profile } = await getProfile(deps, actor);
    await report(deps, actor, { area: "knee", urgent: false, source: "call" });
    const { injuries } = (await getProfile(deps, actor)).profile!;
    expect((await saveProfile(deps, actor, input(profile))).profile.injuries).toEqual(injuries);
    const cleared = await saveProfile(deps, actor, input(profile, { injuries: [{ ...injuries[0], cleared: true }] }));
    expect(cleared.profile.injuries).toEqual([{ ...injuries[0], cleared: true }]);
  });
  it("closes an injury from setup only when it is told to, and keeps one that the request does not name", async () => {
    const actor = await enter("fresh_start");
    const setup = { id: "", area: "wrist", since: "2026-12-26", cleared: false, source: "setup" } as const;
    const { injuries } = (await saveProfile(deps, actor, input(profileOf({ injuries: [setup] })))).profile;
    // The same setup once more, and one that was made before.
    expect((await saveProfile(deps, actor, input(profileOf({ injuries: [setup] })))).profile.injuries).toEqual(injuries);
    expect((await saveProfile(deps, actor, input(profileOf()))).profile.injuries).toEqual(injuries);
    const closed = await saveProfile(deps, actor, input(profileOf({ injuries: [{ ...setup, cleared: true }] })));
    expect(closed.profile.injuries).toEqual([{ ...injuries[0], cleared: true }]);
  });
});

it("a pain report gives the fixed text and a changed plan, once", async () => {
  const actor = await enter();
  const pain = { area: "knee", urgent: false, source: "call" } as const;
  const saved = await report(deps, actor, pain);
  expect(saved.text).toContain("load your knee");
  expect(saved.home.next?.moves.map((move) => move.name)).not.toContain("Squat");
  expect(await report(deps, actor, pain)).toEqual(saved);
  const urgent = await report(deps, actor, { area: "other", urgent: true, source: "call" });
  expect(urgent.text).toContain("dial 112");
  expect(urgent.home.next?.when).not.toContain("today");
});

it("takes made-up form results only from a sample person", async () => {
  const actor = await enter();
  const workoutId = await nextId(actor);
  await edit(actor, (doc) => ({ ...doc, kind: "real" }));
  await expect(recordSet(deps, actor, { workoutId, set: pushUpSet(workoutId) })).rejects.toMatchObject({ code: "INVALID_INPUT", details: { fields: ["source"] } });
  expect((await read(actor)).sets.some((set) => set.workoutId === workoutId)).toBe(false);
  await recordSet(deps, actor, { workoutId, set: pushUpSet(workoutId, { source: "typed", perRep: [] }) });
  expect((await read(actor)).sets.some((set) => set.workoutId === workoutId)).toBe(true);
});
