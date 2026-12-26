import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as profile } from "@/app/api/v1/profile/route";
import { DELETE as drop, PUT as save } from "@/app/api/v1/plan/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { GET as workout } from "@/app/api/v1/workouts/[id]/route";
import type { PlanRequest } from "@/contracts/plan";
import { EXERCISES } from "@/domain/library/exercises";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { ORIGIN, post, setUpServer } from "./setup";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
async function call(handler: Handler, cookie: string, method: string, body?: unknown, id = "") {
  const request = method === "GET" ? new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } })
    : new Request(post("/api/v1/x", body ?? "", { cookie, ...(body === undefined && { "content-type": null }) }), { method });
  const response = await handler(request, { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie") };
}
const signIn = async (): Promise<string> =>
  (await call(enter, `maaya_invite=${seal({ inv: inviteMark() })}`, "POST", { persona: "sample_beginner" })).cookie!.split(";")[0]!;

const PLAN: PlanRequest = { days: [{ items: [{ exerciseId: "glute_bridge", sets: 3, reps: 14 }, { exerciseId: "reverse_lunge", sets: 2, reps: 8 }] }] };

it("saves the own plan, says what it leaves out, and goes back", async () => {
  const cookie = await signIn();
  const before = (await call(profile, cookie, "GET")).body;
  expect(before).not.toHaveProperty("ownPlan");

  const saved = await call(save, cookie, "PUT", PLAN);
  expect(saved.status).toBe(200);
  const { next } = saved.body.home;
  expect(next).toMatchObject({ isOwn: true, moves: [{ name: "Glute bridge" }] });
  expect((await call(workout, cookie, "GET", undefined, next.id)).body.leftOut).toEqual([{ name: "Reverse lunge", why: "For later: a harder move" }]);
  expect((await call(profile, cookie, "GET")).body.ownPlan).toMatchObject(PLAN);

  const back = await call(drop, cookie, "DELETE");
  expect(back.status).toBe(200);
  expect(back.body.home.next).not.toHaveProperty("isOwn");
  expect(back.body.home.next.id).toBe(next.id);
  expect((await call(profile, cookie, "GET")).body).toEqual(before);
  expect((await call(drop, cookie, "DELETE")).status).toBe(200);
});

const items = (...list: unknown[]) => ({ days: [{ items: list }] });
const good = { exerciseId: "squat", sets: 3, reps: 10 };
it.each<[string, unknown]>([
  ["an unknown move", items(good, { ...good, exerciseId: "burpee" })],
  ["no move", items({ sets: 3, reps: 10 })],
  ["words from the page", items({ ...good, said: "Squats" })],
  ["seconds for a move that is counted", items({ exerciseId: "squat", sets: 3, holdSeconds: 30 })],
  ["reps for a move that is held", items({ exerciseId: "plank", sets: 3, reps: 10 })],
  ["both", items({ ...good, holdSeconds: 30 })],
  ["neither", items({ exerciseId: "squat", sets: 3 })],
  ["too many sets", items({ ...good, sets: 6 })],
  ["too many reps", items({ ...good, reps: 51 })],
  ["a move twice in a day", items(good, good)],
  ["an empty day", items()],
  ["no day", { days: [] }],
  ["eight days", { days: Array.from({ length: 8 }, () => ({ items: [good] })) }],
  ["nine moves", items(...EXERCISES.slice(0, 9).map(({ id, measure }) => ({ exerciseId: id, sets: 2, ...(measure === "hold" ? { holdSeconds: 20 } : { reps: 8 }) })))],
  ["only moves this person should not do", items({ exerciseId: "reverse_lunge", sets: 2, reps: 8 })],
])("refuses %s and keeps the plan", async (_, body) => {
  const cookie = await signIn();
  const reply = await call(save, cookie, "PUT", body);
  expect([reply.status, reply.body.error.code]).toEqual([400, "INVALID_INPUT"]);
  expect((await call(profile, cookie, "GET")).body).not.toHaveProperty("ownPlan");
});

it("takes the largest plan, which is under 6 KB", async () => {
  const day = { items: EXERCISES.toSorted((a, b) => b.id.length - a.id.length).slice(0, 8).map(({ id, measure }) =>
    ({ exerciseId: id, sets: 5, ...(measure === "hold" ? { holdSeconds: 180 } : { reps: 50 }), weightKg: 199.5 })) };
  const body = { days: Array.from({ length: 7 }, () => day) };
  expect(JSON.stringify(body).length).toBeLessThan(6_000);
  expect((await call(save, await signIn(), "PUT", body)).status).toBe(200);
});

it("needs somebody who is signed in", async () => {
  expect((await call(save, "", "PUT", PLAN)).status).toBe(401);
  expect((await call(drop, "", "DELETE")).status).toBe(401);
});
