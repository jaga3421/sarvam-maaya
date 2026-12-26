import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryUserStore } from "@/adapters/memory/stores";
import { addMinutes, addSeconds } from "@/domain/time";
import type { Call, UserDoc } from "@/domain/types";
import { buildPersona } from "@/dummy/personas";
import type { PushMessage } from "@/ports/push";
import type { Actor, DueStore, UserStore } from "@/ports/store";
import { respond } from "@/services/calls";
import type { Deps } from "@/services/deps";
import { saveDevice } from "@/services/devices";
import { getHome } from "@/services/home";
import { report } from "@/services/pain";
import { setConsent } from "@/services/profile";
import { createCall, getActive, ringDue, ringNow } from "@/services/ring";
import { startSession } from "@/services/session";
import { decide } from "@/services/workouts";

const EIGHT = "2026-12-26T02:30:00.000Z";   // 8 AM in India
const at = (minutes: number) => addMinutes(EIGHT, minutes);

let now: string;
let store: UserStore & DueStore;
let deps: Deps & { due: DueStore };
let sent: { userId: string; message: PushMessage; stateThen: string | undefined }[];
let errors: unknown[];

const read = async (actor: Actor): Promise<UserDoc> => (await store.read(actor))!;
const edit = (actor: Actor, change: (doc: UserDoc) => UserDoc) => store.update(actor, (doc) => ({ doc: change(doc), result: null }));
const run = async (time = now) => {
  now = time;
  return ringDue(deps, (error) => errors.push(error));
};

/** A sample person with a phone, whose only calls are these, for the workout of this evening. */
async function person(...calls: Partial<Call>[]): Promise<Actor> {
  const actor: Actor = { kind: "user", userId: (await startSession(deps, "sample_beginner")).userId };
  await setConsent(deps, actor, { kind: "calls", granted: true });
  await saveDevice(deps, actor, { endpoint: `https://fcm.googleapis.com/fcm/send/${actor.userId}`, keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) }, platform: "android" });
  const workoutId = (await getHome(deps, actor)).next!.id;
  await edit(actor, (doc) => ({ ...doc, calls: calls.map((changes): Call => ({
    id: randomUUID(), workoutId, kind: "pre_workout", dueAt: EIGHT, state: "scheduled", attempt: 1, origin: "plan", events: [], ...changes,
  })) }));
  return actor;
}
const states = async (actor: Actor) => (await read(actor)).calls.map(({ attempt, state, dueAt }) => [attempt, state, dueAt]);

beforeEach(() => {
  now = at(-60);
  sent = [];
  errors = [];
  store = memoryUserStore();
  deps = {
    store, due: store, hasTimer: true, clock: () => now, ids: () => randomUUID(), people: buildPersona, appOrigin: "https://maaya.test",
    push: {
      send: async ({ endpoint }, message) => {
        const userId = endpoint.split("/").at(-1)!;
        const call = (await read({ kind: "user", userId })).calls.find(({ id }) => id === message.tag);
        sent.push({ userId, message, stateThen: call?.state });
        return 201;
      },
    },
  };
});

describe("the table of times", () => {
  it("rings twice, five minutes apart, and then gives up", async () => {
    const actor = await person({});
    const missed = async () => (await getHome(deps, actor)).missedCall;
    expect(await run(at(-1))).toEqual({ users: 0, rang: 0, pushed: 0, reminded: 0, missed: 0, failed: 0 });

    expect(await run(EIGHT)).toEqual({ users: 1, rang: 1, pushed: 1, reminded: 0, missed: 0, failed: 0 });
    expect(await states(actor)).toEqual([[1, "ringing", EIGHT]]);
    const first = (await read(actor)).calls[0]!.id;
    expect(sent).toEqual([{ userId: actor.userId, stateThen: "ringing", message: {
      title: "Coach is calling", body: "Tap to answer.", navigate: `https://maaya.test/app/live?call=${first}`, tag: first,
    } }]);

    expect(await run(at(1))).toMatchObject({ rang: 0, missed: 1 });
    expect(await states(actor)).toEqual([[1, "missed", EIGHT], [2, "scheduled", at(6)]]);
    expect(await missed()).toBe("today at 8:00 AM");
    expect(await run(at(5))).toMatchObject({ users: 0 });

    expect(await run(at(6))).toMatchObject({ rang: 1 });
    expect(await states(actor)).toEqual([[1, "missed", EIGHT], [2, "ringing", at(6)]]);
    expect(await missed()).toBeNull();

    expect(await run(at(7))).toMatchObject({ rang: 0, missed: 1 });
    for (let minute = 8; minute < 60; minute++) await run(at(minute));
    expect(await states(actor)).toEqual([[1, "missed", EIGHT], [2, "missed", at(6)]]);
    expect(sent).toHaveLength(2);
    expect(await missed()).toBe("today at 8:06 AM");
  });
  it("rings 10 minutes late, but not 11", async () => {
    const actor = await person({});
    expect(await run(at(11))).toMatchObject({ rang: 0, missed: 1 });
    expect(await states(actor)).toEqual([[1, "missed", EIGHT]]);
    expect(sent).toEqual([]);
    await person({});
    expect(await run(at(10))).toMatchObject({ rang: 1 });
  });
  it("makes the second try also when the app looks before the timer", async () => {
    const actor = await person({});
    await run(EIGHT);
    now = at(1);
    await getHome(deps, actor);
    expect(await run()).toMatchObject({ rang: 0 });
    expect(await states(actor)).toEqual([[1, "missed", EIGHT], [2, "scheduled", at(6)]]);
  });
});

describe("runs and people", () => {
  it("pushes once when two runs go together", async () => {
    const actor = await person({}, { kind: "reminder" });
    now = EIGHT;
    const runs = await Promise.all([run(), run()]);
    expect(runs.reduce((sum, { rang }) => sum + rang, 0)).toBe(1);
    expect(runs.reduce((sum, { reminded }) => sum + reminded, 0)).toBe(1);
    expect(sent.map(({ message }) => message.title).toSorted()).toEqual(["Coach is calling", "Workout at 7:00 PM"]);
    expect((await read(actor)).calls.map(({ state }) => state)).toEqual(["ringing", "completed"]);
  });
  it("goes on when one person fails, and says nothing of somebody who is gone", async () => {
    const people = [await person({}), await person({}), await person({})];
    const { update } = store;
    deps.store = { ...store, update: (actor, change) =>
      actor.userId === people[0]!.userId ? Promise.reject(new Error("broken")) : update(actor, change) };
    deps.due = { dueUsers: async (time, limit) => [...await store.dueUsers(time, limit), "gone"] };
    expect(await run(EIGHT)).toEqual({ users: 4, rang: 2, pushed: 2, reminded: 0, missed: 0, failed: 1 });
    expect(errors).toEqual([new Error("broken")]);
    expect(sent.map(({ userId }) => userId).toSorted()).toEqual([people[1]!.userId, people[2]!.userId].toSorted());
  });
  it("tells a ring that a device took from one that nobody heard", async () => {
    await person({});
    const { send } = deps.push;
    deps.push = { send: async (...all) => (await send(...all), 410) };
    expect(await run(EIGHT)).toMatchObject({ rang: 1, pushed: 0 });
  });
  it("takes 50 people in a run, and the others in the next one", async () => {
    for (let i = 0; i < 53; i++) await person({});
    expect(await run(EIGHT)).toMatchObject({ users: 50, rang: 50 });
    expect(await run()).toMatchObject({ users: 3, rang: 3 });
  });
});

describe("reminders", () => {
  it("are over once sent, say only the time, and are never repeated", async () => {
    const actor = await person({ kind: "reminder" });
    expect(await run(EIGHT)).toMatchObject({ rang: 0, reminded: 1 });
    const [call] = (await read(actor)).calls;
    expect(call).toMatchObject({ state: "completed", endedAt: EIGHT });
    expect(sent.map(({ message }) => message)).toEqual([
      { title: "Workout at 7:00 PM", body: "Tap to see your moves.", navigate: "https://maaya.test/app/live", tag: call!.id },
    ]);
    for (let minute = 1; minute < 15; minute++) await run(at(minute));
    expect(sent).toHaveLength(1);
    expect((await getHome(deps, actor)).missedCall).toBeNull();
  });
  it("still come while a call rings, and a second call waits", async () => {
    const actor = await person({ state: "ringing", ringingAt: EIGHT }, { kind: "reminder" }, {});
    expect(await run(addSeconds(EIGHT, 30))).toMatchObject({ rang: 0, reminded: 1 });
    expect((await states(actor))[2]).toEqual([1, "scheduled", EIGHT]);
  });
});

describe("nobody is disturbed", () => {
  it("while resting after an urgent report, also not by a call asked for before", async () => {
    const actor = await person({});
    await report(deps, actor, { area: "knee", urgent: true, source: "set" });
    // Put there by hand, as if something had left them behind.
    const { id: workoutId } = (await read(actor)).workouts.find(({ state }) => state === "planned")!;
    await edit(actor, (doc) => ({ ...doc, calls: (["pre_workout", "reminder", "post_workout"] as const).flatMap((kind) =>
      (["plan", "manual"] as const).map((origin): Call => ({
        id: randomUUID(), workoutId, kind, dueAt: EIGHT, state: "scheduled", attempt: 1, origin, events: [],
      }))) }));
    for (let minute = 0; minute < 30; minute++) expect(await run(at(minute))).toMatchObject({ rang: 0, reminded: 0, failed: 0 });
    expect(sent).toEqual([]);
  });
  it("after an urgent report while the phone rings: no second try", async () => {
    const actor = await person({});
    await run(EIGHT);
    now = addSeconds(EIGHT, 30);
    await report(deps, actor, { area: "knee", urgent: true, source: "set" });
    for (let minute = 1; minute < 20; minute++) await run(at(minute));
    expect(sent).toHaveLength(1);
  });
  it("without consent, after skipping, or once the workout has begun", async () => {
    await setConsent(deps, await person({}), { kind: "calls", granted: false });
    const skipped = await person({});
    await decide(deps, skipped, { workoutId: (await read(skipped)).calls[0]!.workoutId, decision: { action: "skip" } });
    const busy = await person({}, { kind: "reminder" });
    await edit(busy, (doc) => ({ ...doc, workouts: doc.workouts.map((item) => (item.id === doc.calls[0]!.workoutId ? { ...item, state: "in_progress" } : item)) }));
    expect(await run(EIGHT)).toMatchObject({ rang: 0, reminded: 0, failed: 0 });
    expect(sent).toEqual([]);
  });
});

it("leaves a call the person asked for to its own ring, unless that was lost", async () => {
  const actor = await person();
  now = EIGHT;
  const { call } = await createCall(deps, actor, { kind: "pre_workout", delaySeconds: 0 });
  expect(await run()).toMatchObject({ rang: 0 });
  expect(await run(at(1))).toMatchObject({ rang: 1 });
  expect(await ringNow(deps, actor, call.id)).toMatchObject({ rang: false });
  expect(sent).toHaveLength(1);
});

describe("later", () => {
  const putOff = async (actor: Actor) => {
    now = EIGHT;
    const id = (await read(actor)).calls[0]!.id;
    await ringNow(deps, actor, id);
    now = addSeconds(EIGHT, 30);
    return respond(deps, actor, { callId: id, choice: "later" });
  };
  it("rings again after half an hour, and says so", async () => {
    const actor = await person({});
    expect(await putOff(actor)).toMatchObject({ ringsAt: "8:30 AM", moved: null });
    expect(await run(at(30))).toMatchObject({ rang: 0 });
    expect(await run(at(31))).toMatchObject({ rang: 1 });
  });
  it("promises nothing without a timer", async () => {
    const actor = await person({});
    deps.hasTimer = false;
    expect(await putOff(actor)).toMatchObject({ ringsAt: null });
  });
});

describe("the open app", () => {
  const active = async (actor: Actor) => (await getActive(deps, actor, { canRing: true })).call;
  it("takes a due call itself, and the timer then leaves it alone", async () => {
    const actor = await person({ kind: "reminder" }, {});
    now = EIGHT;
    // The timer goes first, because only its ring sends a push.
    expect(await active(actor)).toBeNull();
    now = addSeconds(EIGHT, 20);
    expect(await active(actor)).toMatchObject({ kind: "pre_workout", state: "ringing" });
    expect(await run()).toMatchObject({ rang: 0, reminded: 1 });
  });
  it("takes no planned call without a timer", async () => {
    const actor = await person({});
    deps.hasTimer = false;
    now = at(1);
    expect(await active(actor)).toBeNull();
  });
});
