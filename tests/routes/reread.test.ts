import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ErrorBody } from "@/contracts/errors";
import type { HomeView } from "@/contracts/calls";
import { lines, ORIGIN, post, setUpServer } from "./setup";

const KEY = "test-key-not-real";
const NOTE = "secretive push-ups 10 and 8, my knee hurts";
const READING = {
  felt: null, pain_area: "knee",
  entries: [{ move: "push_up", said: "push-ups", sets: [{ reps: 10, seconds: null, weight_kg: null }, { reps: 8, seconds: null, weight_kg: null }] }],
};
let app: Awaited<ReturnType<typeof load>>;
let sarvam: ReturnType<typeof vi.fn<typeof fetch>>;

/** With the real adapter, so that its log is looked at too. Only the network is not real. */
async function load() {
  vi.stubEnv("SARVAM_API_KEY", KEY);
  vi.stubEnv("SARVAM_FAKE", "0");
  vi.resetModules();
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  const [reread, enter, home, decision, cookies, invite] = await Promise.all([
    import("@/app/api/v1/logs/reread/route"), import("@/app/api/v1/session/route"), import("@/app/api/v1/home/route"),
    import("@/app/api/v1/workouts/[id]/decision/route"), import("@/server/cookies"), import("@/server/invite"),
  ]);
  return { reread: reread.POST, enter: enter.POST, home: home.GET, decision: decision.POST, ...cookies, ...invite };
}
const says = (content: unknown) => Response.json({ choices: [{ finish_reason: "stop", message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] });

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  setUpServer();
  sarvam = vi.fn<typeof fetch>(async () => says(READING));
  vi.stubGlobal("fetch", sarvam);
  app = await load();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const params = (id = "") => ({ params: Promise.resolve({ id }) });
async function person() {
  const response = await app.enter(post("/x", { persona: "sample_beginner" }, { cookie: `maaya_invite=${app.seal({ inv: app.inviteMark() })}`, "x-real-ip": randomUUID() }), params());
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  const { next } = (await (await app.home(new Request(`${ORIGIN}/x`, { headers: { cookie } }), params())).json()) as HomeView;
  return { cookie, id: next!.id };
}
const ask = ({ cookie, id }: { cookie: string; id: string }, { note = NOTE as unknown, address = "203.0.113.1" } = {}) =>
  app.reread(post("/api/v1/logs/reread", { workoutId: id, note }, { cookie, "x-real-ip": address }), params());
const code = async (response: Response) => ((await response.json()) as ErrorBody).error.code;

it("gives the second reading, and writes nothing of the note or the reply in the log of the server", async () => {
  const response = await ask(await person());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ moves: [{ exerciseId: "push_up", sets: [{ reps: 10 }, { reps: 8 }] }], pain: { area: "knee" } });
  expect(String(sarvam.mock.calls[0]![1]!.body)).toContain("secretive");
  expect(lines()).toContainEqual(expect.objectContaining({ route: "/api/v1/logs/reread", status: 200 }));
  expect(JSON.stringify(lines())).not.toMatch(/secretive|push|knee|hurts|test-key/i);
});

it.each<[string, () => Promise<Response>]>([
  ["an error that repeats the note", async () => Response.json({ error: { message: `${NOTE} ${KEY}` } }, { status: 400 })],
  ["a reply that is no JSON", async () => says(`Here you go: ${NOTE}`)],
  ["a reply of another shape", async () => says({ entries: NOTE })],
  ["a lost connection", async () => { throw new TypeError(`${NOTE} ${KEY}`); }],
])("logs nothing of the note after %s", async (_, answer) => {
  sarvam.mockImplementation(answer);
  const response = await ask(await person());
  expect(response.status).toBeGreaterThanOrEqual(500);
  expect(await response.text()).not.toMatch(/secretive|knee|test-key/i);
  expect(lines()).toContainEqual(expect.objectContaining({ upstream: "language-model" }));
  expect(JSON.stringify(lines())).not.toMatch(/secretive|push|knee|hurts|test-key/i);
});

it("refuses strangers, other people's and closed workouts, and notes of a wrong length, before anything is sent", async () => {
  const [one, two] = [await person(), await person()];
  expect(await code(await ask({ ...one, cookie: "" }))).toBe("NOT_SIGNED_IN");
  expect(await code(await ask({ ...one, cookie: two.cookie }))).toBe("NOT_FOUND");
  for (const note of ["", "  ", "x".repeat(1_001), 7]) expect((await ask(one, { note })).status).toBe(400);
  expect((await app.decision(post("/x", { action: "skip" }, { cookie: one.cookie }), params(one.id))).ok).toBe(true);
  expect(await code(await ask(one))).toBe("WORKOUT_CLOSED");
  expect(sarvam).not.toHaveBeenCalled();
});

it("stops one address after 300 a day, whoever asks there, and no other address", async () => {
  const people = [];
  for (let i = 0; i < 9; i++) people.push(await person());
  // 40 is the limit of one person, so these are 8 people.
  for (let i = 0; i < 300; i++) expect((await ask(people[Math.floor(i / 40)]!)).status).toBe(200);
  const late = people[8]!;
  const response = await ask(late);
  expect(response.status).toBe(429);
  expect(((await response.json()) as ErrorBody).error).toMatchObject({ code: "RATE_LIMITED", message: expect.stringContaining("tomorrow") });
  expect(sarvam).toHaveBeenCalledTimes(300);
  expect((await ask(late, { address: "203.0.113.2" })).status).toBe(200);
});
