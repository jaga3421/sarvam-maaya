import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryUserStore } from "@/adapters/memory/stores";
import { DeviceRequest } from "@/contracts/devices";
import { addMinutes, addSeconds } from "@/domain/time";
import type { Call, Device, UserDoc } from "@/domain/types";
import { buildPersona } from "@/dummy/personas";
import type { PushMessage } from "@/ports/push";
import type { Actor, UserStore } from "@/ports/store";
import type { Deps } from "@/services/deps";
import { removeDevice, saveDevice } from "@/services/devices";
import { getHome } from "@/services/home";
import { report } from "@/services/pain";
import { setConsent } from "@/services/profile";
import { createCall, getActive, ringAfter, ringNow } from "@/services/ring";
import { startSession } from "@/services/session";
import { confirmLog, decide } from "@/services/workouts";

const MORNING = "2026-12-26T03:30:00.000Z";   // 9 AM in India
const PHONE = "https://fcm.googleapis.com/fcm/send/phone";
const LAPTOP = "https://web.push.apple.com/laptop";
const KEYS = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
const LOG = { entries: [{ exerciseId: "push_up", variant: "knee" as const, sets: [{ reps: 10 }] }], source: "typed" as const };

let now: string;
let store: UserStore;
let deps: Deps;
let actor: Actor;
let sent: { endpoint: string; message: PushMessage; stateThen: string | undefined }[];
let answers: Record<string, number>;

beforeEach(async () => {
  now = MORNING;
  sent = [];
  answers = {};
  store = memoryUserStore();
  deps = {
    store, clock: () => now, ids: () => randomUUID(), people: buildPersona, appOrigin: "https://maaya.test",
    push: {
      send: async ({ endpoint }, message) => {
        sent.push({ endpoint, message, stateThen: (await read()).calls.find(({ id }) => id === message.tag)?.state });
        return answers[endpoint] ?? 201;
      },
    },
  };
  actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
  await setConsent(deps, actor, { kind: "calls", granted: true });
});

const read = async (): Promise<UserDoc> => (await store.read(actor))!;
const code = (work: Promise<unknown>): Promise<string> => work.then(() => "no error", (error) => error.code);
const callOf = async (id: string): Promise<Call> => (await read()).calls.find((call) => call.id === id)!;
const edit = (change: (doc: UserDoc) => UserDoc) => store.update(actor, (doc) => ({ doc: change(doc), result: null }));
const add = (endpoint: string, platform: Device["platform"] = "android") => saveDevice(deps, actor, { endpoint, keys: KEYS, platform });
const ask = async (delaySeconds: 0 | 20 | 60 | 120 = 0, kind: "pre_workout" | "post_workout" = "pre_workout") =>
  (await createCall(deps, actor, { kind, delaySeconds })).call;
const firstWorkout = async () => (await getHome(deps, actor)).next!.id;

describe("asking for a call", () => {
  it("takes over the planned call and makes it manual", async () => {
    now = "2026-12-26T01:30:00.000Z";   // 7 AM, before today's planned call
    actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
    await setConsent(deps, actor, { kind: "calls", granted: true });
    const workoutId = await firstWorkout();
    const planned = (await read()).calls.find((call) => call.kind === "pre_workout" && call.workoutId === workoutId)!;
    expect(planned.origin).toBe("plan");
    const before = (await read()).calls.length;
    expect(await ask(20)).toMatchObject({ id: planned.id, kind: "pre_workout", state: "scheduled" });
    expect(await callOf(planned.id)).toMatchObject({ origin: "manual", dueAt: addSeconds(now, 20) });
    expect((await read()).calls).toHaveLength(before);
  });
  it("makes one when none is waiting", async () => {
    await edit((doc) => ({ ...doc, calls: [] }));
    const { id } = await ask(60);
    expect((await read()).calls).toEqual([expect.objectContaining({ id, origin: "manual", attempt: 1, dueAt: addSeconds(MORNING, 60) })]);
  });
  it("needs a profile, consent, a workout and a free line", async () => {
    expect(await code(ask(0, "post_workout"))).toBe("NOT_FOUND");
    const { id } = await ask();
    await ringNow(deps, actor, id);
    expect(await code(ask())).toBe("CALL_BUSY");
    await setConsent(deps, actor, { kind: "calls", granted: false });
    expect(await code(ask())).toBe("CONSENT_NEEDED");
    actor = { kind: "user", userId: (await startSession(deps, "fresh_start")).userId };
    expect(await code(ask())).toBe("PROFILE_NEEDED");
  });
  it("asks about today's closed workout for the second kind", async () => {
    const workoutId = await firstWorkout();
    await decide(deps, actor, { workoutId, decision: { action: "skip" } });
    const call = await ask(0, "post_workout");
    expect(call.workout.id).toBe(workoutId);
    expect(await ringNow(deps, actor, call.id)).toMatchObject({ rang: true });
  });
});

describe("ringing", () => {
  it("is saved before the push, which says nothing about the person", async () => {
    await add(PHONE);
    const { id } = await ask();
    expect(await ringNow(deps, actor, id)).toEqual({ rang: true, pushed: 1 });
    expect(sent).toEqual([{
      endpoint: PHONE, stateThen: "ringing",
      message: { title: "Coach is calling", body: "Tap to answer.", navigate: `https://maaya.test/app/live?call=${id}`, tag: id },
    }]);
    expect((await read()).devices[0]).toMatchObject({ lastOkAt: MORNING, lastStatus: 201, failures: 0 });
  });
  it("pushes once when two rings run together", async () => {
    await add(PHONE);
    const { id } = await ask();
    const rings = await Promise.all([ringNow(deps, actor, id), ringNow(deps, actor, id)]);
    expect(rings.filter(({ rang }) => rang)).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });
  it("does nothing for a call that is cancelled, unknown or beside another one", async () => {
    await add(PHONE);
    const { id } = await ask();
    await setConsent(deps, actor, { kind: "calls", granted: false });
    const none = { rang: false, pushed: 0 };
    expect(await ringNow(deps, actor, id)).toEqual(none);
    expect(await ringNow(deps, actor, randomUUID())).toEqual(none);
    await setConsent(deps, actor, { kind: "calls", granted: true });
    const { id: one } = await ask();
    const later = (await read()).calls.find((call) => call.state === "scheduled" && call.id !== one)!;
    await edit((doc) => ({ ...doc, calls: doc.calls.map((call) => (call.id === later.id ? { ...call, dueAt: MORNING } : call)) }));
    await ringNow(deps, actor, one);
    expect(await ringNow(deps, actor, later.id)).toEqual(none);
    expect(sent).toHaveLength(1);
  });
  it("follows the last delay when someone asks twice", async () => {
    const { id } = await ask(20);
    expect((await ask(120)).id).toBe(id);
    now = addSeconds(MORNING, 20);
    expect((await ringNow(deps, actor, id)).rang).toBe(false);
    now = addSeconds(MORNING, 120);
    expect((await ringNow(deps, actor, id)).rang).toBe(true);
  });
  it("waits as the system, and the person need not be signed in", async () => {
    const { id } = await ask(20);
    const waited: number[] = [];
    const rang = await ringAfter(deps, actor.userId, id, 20, async (seconds) => {
      waited.push(seconds);
      now = addSeconds(now, seconds);
    });
    expect([waited, rang.rang]).toEqual([[20], true]);
    expect(await ringAfter(deps, randomUUID(), id, 0, async () => {})).toEqual({ rang: false, pushed: 0 });
  });
  it("removes a device that is gone, and the others still ring", async () => {
    await add(PHONE);
    await add(LAPTOP, "ios");
    answers[PHONE] = 410;
    expect(await ringNow(deps, actor, (await ask()).id)).toEqual({ rang: true, pushed: 1 });
    expect(sent.map(({ endpoint }) => endpoint).sort()).toEqual([PHONE, LAPTOP].sort());
    expect((await read()).devices.map(({ endpoint }) => endpoint)).toEqual([LAPTOP]);
  });
  it("removes a device after five failures in a row", async () => {
    await add(PHONE);
    answers[PHONE] = 0;
    for (let failures = 1; failures <= 5; failures++) {
      await ringNow(deps, actor, (await ask()).id);
      expect((await read()).devices.map((device) => device.failures)).toEqual(failures < 5 ? [failures] : []);
      now = addMinutes(now, 2);   // the ring ends unanswered
    }
  });
});

describe("a day of rest after an urgent report", () => {
  it("lets only a call the person asked for ring", async () => {
    await add(PHONE);
    const { postCallId } = await confirmLog(deps, actor, { workoutId: await firstWorkout(), log: LOG });
    await edit((doc) => ({ ...doc, restUntil: addMinutes(MORNING, 1440) }));
    expect(await ringNow(deps, actor, postCallId!)).toEqual({ rang: false, pushed: 0 });
    now = addSeconds(MORNING, 60);
    expect((await getActive(deps, actor)).call).toBeNull();
    expect((await ask(0, "post_workout")).id).toBe(postCallId);
    expect(await ringNow(deps, actor, postCallId!)).toEqual({ rang: true, pushed: 1 });
  });
  it("cancels a ring that was on its way", async () => {
    const { id } = await ask(20);
    await report(deps, actor, { area: "other", urgent: true, source: "log" });
    now = addSeconds(MORNING, 20);
    expect((await ringNow(deps, actor, id)).rang).toBe(false);
  });
});

describe("the active call", () => {
  it("is null, then the ringing one", async () => {
    expect(await getActive(deps, actor)).toEqual({ call: null, urgentCallId: null });
    const { id } = await ask();
    await ringNow(deps, actor, id);
    expect((await getActive(deps, actor)).call).toMatchObject({ id, state: "ringing", ringEndsAt: addSeconds(MORNING, 60) });
  });
  it("starts a lost ring, but leaves the normal one time to send its push", async () => {
    const { id } = await ask(20);
    for (const seconds of [19, 21, 34]) {
      now = addSeconds(MORNING, seconds);
      expect((await getActive(deps, actor)).call).toBeNull();
    }
    now = addSeconds(MORNING, 35);
    expect((await getActive(deps, actor)).call).toMatchObject({ id, state: "ringing" });
  });
  it("also starts a lost second call, and never a planned first one", async () => {
    const { postCallId } = await confirmLog(deps, actor, { workoutId: await firstWorkout(), log: LOG });
    now = addSeconds(MORNING, 15);
    expect((await getActive(deps, actor)).call?.id).toBe(postCallId);

    actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
    await setConsent(deps, actor, { kind: "calls", granted: true });
    const planned = (await read()).calls.find((call) => call.kind === "pre_workout")!;
    now = addMinutes(planned.dueAt, 1);
    expect((await getActive(deps, actor)).call).toBeNull();
  });
});

describe("devices", () => {
  it("are saved once for each address, and removed", async () => {
    const { id } = await add(PHONE);
    expect(await add(PHONE)).toEqual({ id });
    const newKeys = { p256dh: "C".repeat(87), auth: "D".repeat(22) };
    expect(await saveDevice(deps, actor, { endpoint: PHONE, keys: newKeys, platform: "android" })).toEqual({ id });
    expect((await read()).devices).toEqual([expect.objectContaining({ id, keys: newKeys })]);
    expect((await getHome(deps, actor)).pushReady).toBe(true);
    await removeDevice(deps, actor, { endpoint: PHONE });
    await removeDevice(deps, actor, { endpoint: PHONE });
    expect((await getHome(deps, actor)).pushReady).toBe(false);
  });
  it("keep to the last ten", async () => {
    for (let i = 0; i < 12; i++) await add(`${PHONE}${i}`);
    expect((await read()).devices.map(({ endpoint }) => endpoint)).toEqual(Array.from({ length: 10 }, (_, i) => `${PHONE}${i + 2}`));
  });
  it.each([
    [PHONE, true], ["https://updates.push.services.mozilla.com/wpush/v2/a", true], [LAPTOP, true], ["https://wns2-by3p.notify.windows.com/w/?token=a", true],
    ["http://fcm.googleapis.com/a", false], ["https://evilfcm.googleapis.com.example.com/a", false], ["https://notfcm.googleapis.com/a", false],
    ["https://fcm.googleapis.com@example.com/a", false], ["https://user:pass@fcm.googleapis.com/a", false], ["https://fcm.googleapis.com:8443/a", false],
    ["https://127.0.0.1/a", false], ["nonsense", false], [`${PHONE}${"a".repeat(1000)}`, false],
  ])("with the address %s are accepted: %s", (endpoint, isFine) =>
    expect(DeviceRequest.safeParse({ endpoint, keys: KEYS, platform: "ios" }).success).toBe(isFine));
  it("need keys of the right size", () => {
    for (const keys of [{ ...KEYS, auth: "A" }, { ...KEYS, p256dh: "B".repeat(40) }, { ...KEYS, auth: "!".repeat(22) }]) {
      expect(DeviceRequest.safeParse({ endpoint: PHONE, keys, platform: "ios" }).success).toBe(false);
    }
  });
});

it("home knows about an open injury and the rest after an urgent report", async () => {
  expect(await getHome(deps, actor)).toMatchObject({ hasInjury: false, restUntil: null });
  await report(deps, actor, { area: "knee", urgent: true, source: "set" });
  expect(await getHome(deps, actor)).toMatchObject({ hasInjury: true, restUntil: "tomorrow at 9:00 AM" });
  now = addMinutes(MORNING, 24 * 60);
  expect((await getHome(deps, actor)).restUntil).toBeNull();
  await edit((doc) => ({ ...doc, profile: { ...doc.profile!, injuries: doc.profile!.injuries.map((injury) => ({ ...injury, cleared: true })) } }));
  expect((await getHome(deps, actor)).hasInjury).toBe(false);
});

describe("a missed call", () => {
  const missed = async () => (await getHome(deps, actor)).missedCall;
  const ringOut = async () => {
    const { id } = await ask();
    await ringNow(deps, actor, id);
    expect(await missed()).toBeNull();
    now = addSeconds(now, 61);
  };
  it("is named on home until the next ring, or until the day is over", async () => {
    expect(await missed()).toBeNull();
    await ringOut();
    expect(await missed()).toBe("today at 9:00 AM");
    const { id } = await ask();
    await ringNow(deps, actor, id);
    expect(await missed()).toBeNull();
    now = addSeconds(now, 61);
    expect(await missed()).toBe("today at 9:01 AM");
    now = "2026-12-26T19:00:00.000Z";   // after midnight in India
    expect(await missed()).toBeNull();
  });
  it("is forgotten when its workout is skipped, and one that never rang is not named", async () => {
    await ringOut();
    await decide(deps, actor, { workoutId: await firstWorkout(), decision: { action: "skip" } });
    expect(await missed()).toBeNull();
    await edit((doc) => ({ ...doc, calls: doc.calls.map((call) => ({ ...call, ringingAt: undefined })) }));
    expect(await missed()).toBeNull();
  });
});
