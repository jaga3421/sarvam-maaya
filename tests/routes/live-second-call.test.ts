import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CallTicket } from "@/contracts/calls";
import type { UserDoc } from "@/domain/types";
import { lines, ORIGIN, post, setUpServer } from "./setup";

/** What the routes leave for after their reply. */
const left = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void left.push(work) }));

const SECRET = "test-only-hook-secret-that-is-long-enough-00000";
// The first call stays scripted, so nothing here can come from its settings.
const VOICE = {
  ENGINE_PRE: "scripted", ENGINE_POST: "voice_agent", VOICE_ENABLED: "1", SARVAM_ORG_ID: "org", SARVAM_WORKSPACE_ID: "space",
  SARVAM_POST_AGENT_ID: "agent", SARVAM_POST_AGENT_VERSION: "9", VOICE_HOOK_SECRET: SECRET, SARVAM_FAKE: "1",
};

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
let app: Awaited<ReturnType<typeof load>>;
async function load(settings: Record<string, string> = {}) {
  setUpServer();
  for (const [name, value] of Object.entries({ ...VOICE, ...settings })) vi.stubEnv(name, value);
  vi.resetModules();
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  const [enter, consents, live, log, answer, connected, finish, status, update, pain, ended, home, container, cookies, session, ring, invite, link] = await Promise.all([
    import("@/app/api/v1/session/route"), import("@/app/api/v1/consents/route"), import("@/app/api/v1/live/route"), import("@/app/api/v1/workouts/[id]/log/route"),
    import("@/app/api/v1/calls/[id]/answer/route"), import("@/app/api/v1/calls/[id]/connected/route"), import("@/app/api/v1/calls/[id]/finish/route"),
    import("@/app/api/v1/calls/[id]/route"), import("@/app/api/hooks/voice/update-workout/route"), import("@/app/api/hooks/voice/report-pain/route"),
    import("@/app/api/hooks/voice/call-ended/route"), import("@/app/api/v1/home/route"), import("@/server/container"), import("@/server/cookies"),
    import("@/server/session"), import("@/services/ring"), import("@/server/invite"), import("@/services/voice-link"),
  ]);
  return {
    enter: enter.POST, consents: consents.POST, live: live.GET, log: log.POST, answer: answer.POST, connected: connected.POST, finish: finish.POST, status: status.GET,
    update: update.POST, pain: pain.POST, ended: ended.POST, home: home.GET, ...container, ...cookies, ...session, ...ring, ...invite, ...link,
  };
}
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-26T03:30:00.000Z"), toFake: ["Date"] });
  left.length = 0;
  app = await load();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const LOG = { entries: [{ exerciseId: "push_up", variant: "knee", sets: [{ reps: 10 }, { reps: 10 }] }], source: "typed" };
/** A person whose second call rings. Without `log` nothing is saved for today. */
async function ringing({ isLogged = true } = {}) {
  const entered = await app.enter(post("/api/v1/session", { persona: "sample_beginner" }, { cookie: `maaya_invite=${app.seal({ inv: app.inviteMark() })}` }), { params: Promise.resolve({}) });
  const cookie = entered.headers.get("set-cookie")!.split(";")[0]!;
  const actor = await app.getActor(new Request(ORIGIN, { headers: { cookie } }));
  const call = async (handler: Handler, id = "", body?: unknown) => {
    const request = body === undefined ? new Request(`${ORIGIN}/api/v1/x`, { headers: { cookie } }) : post("/api/v1/x", body, { cookie });
    const response = await handler(request, { params: Promise.resolve({ id }) });
    const text = await response.text();
    expect(response.ok, text).toBe(true);
    return text ? JSON.parse(text) : null;
  };
  await call(app.consents, "", { kind: "calls", granted: true });
  const today = (await call(app.home)).next.id as string;
  const read = async (): Promise<UserDoc> => (await app.getStores().store.read(actor))!;
  let id: string;
  if (isLogged) id = (await call(app.log, today, LOG)).postCallId;
  else {
    // The planned call, two hours after a workout of which nothing was saved.
    const { calls } = await read();
    const planned = calls.find(({ workoutId, kind }) => workoutId === today && kind === "post_workout")!;
    vi.setSystemTime(planned.dueAt);
    id = planned.id;
  }
  left.length = 0;
  expect((await app.ringNow(app.getDeps(), actor, id)).rang).toBe(true);
  const answer = async (body: object = { mic: "granted" }) => (await call(app.answer, id, body)) as CallTicket;
  return { id, today, actor, call, read, answer };
}
async function hook(handler: Handler, body: object) {
  const response = await handler(post("/api/hooks/voice/x", body, { authorization: `Bearer ${SECRET}`, origin: null }), { params: Promise.resolve({}) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
async function talking(options?: { isLogged?: boolean }) {
  const person = await ringing(options);
  const ticket = await person.answer();
  if (ticket.engine !== "voice_agent") throw new Error("not live");
  await app.claimVoiceLink(app.getDeps(), person.actor, "post");
  await person.call(app.connected, person.id, {});
  return { ...person, ticket, token: ticket.agent.callToken };
}
const minutes = () => app.getStores().usage.totalMinutes();
const pushUps = async ({ read, today }: Awaited<ReturnType<typeof ringing>>) => (await read()).workouts
  .filter(({ id, state }) => id !== today && state === "planned").flatMap(({ items }) => items).find(({ exerciseId }) => exerciseId === "push_up")!.reps;

it("goes live with the second agent, its own facts and four minutes", async () => {
  const person = await ringing();
  expect((await person.call(app.live)).call.usesMic).toBe(true);
  const ticket = await person.answer();
  expect(ticket).toMatchObject({
    engine: "voice_agent", kind: "post_workout", maxSeconds: 240,
    agent: { slot: "post", version: 9, variables: { workout_status: "done", workout_summary: "Knee push-ups 2 sets of 10" }, greeting: expect.stringContaining("Workout முடிஞ்சு") },
  });
  expect(await minutes()).toBe(4);
  const none = await ringing({ isLogged: false });
  expect(await none.answer()).toMatchObject({ agent: { variables: { workout_status: "not_logged" }, greeting: expect.stringContaining("இப்போ பேசலாமா?") } });
});

it.each<[Record<string, string>, string | undefined]>([
  [{ VOICE_ENABLED: "0" }, "off"], [{ ENGINE_POST: "" }, undefined], [{ ENGINE_POST: "scripted", ENGINE_PRE: "voice_agent" }, undefined],
  [{ SARVAM_POST_AGENT_ID: "", SARVAM_PRE_AGENT_ID: "first", SARVAM_PRE_AGENT_VERSION: "1" }, undefined], [{ VOICE_HOOK_SECRET: "" }, undefined],
])("with %j the scripted call plays", async (settings, reason) => {
  app = await load(settings);
  const person = await ringing();
  expect((await person.call(app.live)).call).not.toHaveProperty("usesMic");
  const ticket = await person.answer();
  expect([ticket.engine, ticket.fallbackReason]).toEqual(["scripted", reason]);
  await person.call(app.finish, person.id, { by: "coach", seconds: 40, outcome: { felt: "hard", source: "taps" } });
  expect(left).toEqual([]);
  expect(await pushUps(person)).toBe(8);
});

it("without the voice service the script takes over and gives the minutes back", async () => {
  const person = await ringing();
  await person.answer();
  expect(await person.answer({ mic: "granted", fallbackFrom: "voice_agent" })).toMatchObject({ engine: "scripted", fallbackReason: "failed" });
  expect(await minutes()).toBe(0);
});

it("\"hard\" from the agent's notes lowers the next target, once, and the call counts up to four minutes", async () => {
  const person = await talking();
  expect(await pushUps(person)).toBe(10);
  await person.call(app.finish, person.id, { by: "user", seconds: 9 });
  const end = () => hook(app.ended, { call_token: person.token, interaction_id: "i", seconds: "900", felt: "Hard", pain_area: "none", question: "Can I swim tomorrow?" });
  expect((await end()).status).toBe(204);
  expect((await end()).status).toBe(204);
  expect([await pushUps(person), await minutes()]).toEqual([8, 4]);
  expect((await person.read()).calls.find(({ id }) => id === person.id)!.outcome).toEqual({ felt: "hard", note: "can i swim tomorrow?", source: "hook" });
});

it("without a log the coach can move the workout to tomorrow", async () => {
  const person = await talking({ isLogged: false });
  const { body } = await hook(app.update, { call_token: person.token, action: "move", day: "tomorrow" });
  expect(body).toMatchObject({ ok: true, say: expect.stringContaining("The workout is tomorrow at 7:00 PM.") });
});

it("pain told in the call takes the moves out", async () => {
  const person = await talking();
  expect((await hook(app.pain, { call_token: person.token, area: "knee", urgent: "no" })).body.say).toContain("the moves that load your knee");
  // Only the tool may say it is urgent. The notes have no such field.
  await hook(app.ended, { call_token: person.token, pain_area: "knee", urgent: "yes" });
  const doc = await person.read();
  expect(doc.profile!.injuries).toEqual([expect.objectContaining({ area: "knee", source: "call" })]);
  expect(doc).not.toHaveProperty("restUntil");
});

it("the words of a call are nowhere: not saved, not logged and not in a reply", async () => {
  const person = await talking();
  const transcript = [{ who: "coach", text: "How did it feel?" }, { who: "you", text: "blue elephant" }];
  const reply = await person.call(app.finish, person.id, { by: "user", seconds: 9, transcript });
  expect(left).toHaveLength(1);
  await left[0]!();
  expect(lines()).toContainEqual({ after: "call-results", ms: expect.any(Number), from: "nothing" });
  expect(JSON.stringify([reply, lines(), await person.read()])).not.toContain("elephant");
});

it("looks for more only after a live call in which somebody talked, and not days later", async () => {
  const [unused, late] = [await ringing(), await talking()];
  await unused.answer();
  await unused.call(app.finish, unused.id, { by: "user", seconds: 0 });
  expect(left).toEqual([]);
  await late.call(app.finish, late.id, { by: "user", seconds: 5 });
  expect(left).toHaveLength(1);
  vi.setSystemTime("2026-12-27T03:30:00.000Z");
  await late.call(app.finish, late.id, { by: "user", seconds: 5 });
  expect(left).toHaveLength(1);
});
