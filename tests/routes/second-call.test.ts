import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as answer } from "@/app/api/v1/calls/[id]/answer/route";
import { POST as finish } from "@/app/api/v1/calls/[id]/finish/route";
import { POST as consents } from "@/app/api/v1/consents/route";
import { GET as home } from "@/app/api/v1/home/route";
import { POST as pain } from "@/app/api/v1/pain/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { POST as decision } from "@/app/api/v1/workouts/[id]/decision/route";
import { POST as log } from "@/app/api/v1/workouts/[id]/log/route";
import { GET as workout } from "@/app/api/v1/workouts/[id]/route";
import { POST as sets } from "@/app/api/v1/workouts/[id]/sets/route";
import type { CallTicket, HomeView, WorkoutView } from "@/contracts/calls";
import type { Step } from "@/contracts/script";
import { getDeps } from "@/server/container";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { getActor } from "@/server/session";
import { createCall, ringNow } from "@/services/ring";
import { ORIGIN, post, setUpServer } from "./setup";

// From the log to the end of the second call, through the routes. Next.js allows after() only inside a real request.
vi.mock("next/server", () => ({ after: () => {} }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function person({ calls = true, persona = "sample_beginner" } = {}) {
  const response = await enter(post("/api/v1/session", { persona }, { cookie: `maaya_invite=${seal({ inv: inviteMark() })}` }), { params: Promise.resolve({}) });
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  const call = async <T>(handler: Handler, id = "", body?: unknown): Promise<T> => {
    const request = body === undefined ? new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } }) : post("/api/v1/x", body, { cookie });
    const reply = await handler(request, { params: Promise.resolve({ id }) });
    const text = await reply.text();
    expect(reply.ok, text).toBe(true);
    return (text ? JSON.parse(text) : null) as T;
  };
  if (calls) await call(consents, "", { kind: "calls", granted: true });
  const today = (await call<HomeView>(home)).next!.id;
  const actor = await getActor(new Request(ORIGIN, { headers: { cookie } }));
  /** Rings and answers, and gives the steps of the script. */
  const talk = async (callId: string): Promise<Step[]> => {
    expect((await ringNow(getDeps(), actor, callId)).rang).toBe(true);
    return ((await call<CallTicket>(answer, callId, { mic: "granted" })) as CallTicket & { engine: "scripted" }).script.steps;
  };
  return { call, today, talk, ask: async () => (await createCall(getDeps(), actor, { kind: "post_workout", delaySeconds: 0 })).call.id };
}
const pushUps = (workoutId: string, shallow: number) => ({
  id: randomUUID(), workoutId, exerciseId: "push_up", variant: "knee", source: "simulated", reps: 10,
  startedAt: "2026-12-26T03:20:00.000Z", endedAt: "2026-12-26T03:21:00.000Z", faultyReps: {},
  perRep: Array.from({ length: 10 }, (_, index) => ({ index, angles: {}, faults: index < shallow ? ["pushup.shallow"] : [] })),
});
const LOG = { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 10 }] }], source: "typed" };
const words = (steps: Step[], id: string) => steps.find((step) => step.id === id)?.say.map((line) => line.speech).filter((text) => !text.startsWith("I speak English here")).join(" ");
interface Saved { home: HomeView; postCallId: string | null }

it("after 3 shallow of 10 the call names push-up depth and one cue", async () => {
  const { call, today, talk } = await person();
  await call(sets, today, pushUps(today, 3));
  const steps = await talk((await call<Saved>(log, today, LOG)).postCallId!);
  expect(steps.map((step) => step.id)).toEqual(["hello", "form", "felt", "next", "bye"]);
  expect(words(steps, "hello")).toBe("Well done, Asha. Workout finished.");
  expect(words(steps, "form")).toBe("3 of 10 push-ups were not deep enough. Next time: Lower your chest until your elbows are well bent.");
});

it("says nothing about form when the sets were only told, although an older workout had shallow ones", async () => {
  const { call, today, talk } = await person();
  const steps = await talk((await call<Saved>(log, today, LOG)).postCallId!);
  expect(steps.map((step) => step.id)).toEqual(["hello", "felt", "next", "bye"]);
  expect(JSON.stringify(steps)).not.toMatch(/deep|chest|push-up/i);
});

it("\"Hard\" lowers the next push-up target by one step, and saying it twice does not lower it again", async () => {
  const { call, today, talk } = await person();
  const nextPushUps = async () => {
    const { next, upcoming } = await call<HomeView>(home);
    for (const { id } of [next!, ...upcoming]) {
      const item = (await call<WorkoutView>(workout, id)).items.find(({ exerciseId }) => exerciseId === "push_up");
      if (item && id !== today) return item.reps;
    }
    throw new Error("no later push-ups");
  };
  const { postCallId } = await call<Saved>(log, today, LOG);
  expect(await nextPushUps()).toBe(10);
  await talk(postCallId!);
  const end = { by: "coach", seconds: 40, outcome: { felt: "hard", source: "taps" } };
  await call(finish, postCallId!, end);
  expect(await nextPushUps()).toBe(8);
  await call(finish, postCallId!, end);
  expect(await nextPushUps()).toBe(8);
});

it("without a mistake there is no form step", async () => {
  const { call, today, talk } = await person({ persona: "not_a_beginner" });
  const { items } = await call<WorkoutView>(workout, today);
  const { exerciseId, variant, reps, holdSeconds } = items[0]!;
  const entry = { exerciseId, ...(variant && { variant }), sets: [reps === undefined ? { holdSeconds } : { reps }] };
  const steps = await talk((await call<Saved>(log, today, { entries: [entry], source: "typed" })).postCallId!);
  expect(steps.map((step) => step.id)).toEqual(["hello", "felt", "next", "bye"]);
});

it("a day without a log gets \"what happened\", and no blame", async () => {
  const { call, today, talk, ask } = await person();
  await call(decision, today, { action: "skip" });
  const steps = await talk(await ask());
  expect(steps.map((step) => step.id)).toEqual(["hello", "ahead", "bye"]);
  expect(words(steps, "hello")).toBe("Hi Asha. No workout today, and that is okay. What happened?");
  expect(JSON.stringify(steps)).not.toMatch(/streak|should|must|again|missed|only|fail/i);
});

it("a second confirm logs nothing twice, and without consent nobody calls", async () => {
  const { call, today } = await person();
  const first = await call<Saved>(log, today, LOG);
  expect(await call<Saved>(log, today, { ...LOG, entries: [{ exerciseId: "squat", sets: [{ reps: 1 }] }] })).toEqual(first);
  const quiet = await person({ calls: false });
  const saved = await quiet.call<Saved>(log, quiet.today, LOG);
  expect([saved.postCallId, saved.home.streak.current]).toEqual([null, 6]);
});

it("a pain report after the log leaves it saved, and the second call still rings", async () => {
  const { call, today, talk } = await person();
  const { postCallId } = await call<Saved>(log, today, LOG);
  await call(pain, "", { area: "wrist", urgent: false, source: "log" });
  expect((await call<WorkoutView>(workout, today)).state).toBe("done");
  // Not every planned set was done, so pain may have ended it: nothing is praised.
  const hello = words(await talk(postCallId!), "hello");
  expect(hello).toContain("You stopped early");
  expect(hello).not.toMatch(/well done|finished/i);
});
