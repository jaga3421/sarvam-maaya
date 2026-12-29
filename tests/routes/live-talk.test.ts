import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VoiceTicket } from "@/contracts/calls";
import type { UserDoc } from "@/domain/types";
import { ORIGIN, post, setUpServer } from "./setup";

const SECRET = "test-only-hook-secret-that-is-long-enough-00000";
const NOW = "2026-12-26T03:30:00.000Z"; // 9:00 AM for the sample person, whose workout is today at 7:00 PM
const VOICE = {
  VOICE_ENABLED: "1", SARVAM_ORG_ID: "org", SARVAM_WORKSPACE_ID: "space", SARVAM_ANY_AGENT_ID: "agent", SARVAM_ANY_AGENT_VERSION: "3",
  VOICE_HOOK_SECRET: SECRET, SARVAM_FAKE: "0", SARVAM_API_KEY: "no-key", SARVAM_VOICE_API_KEY: "no-key",
};
const upstream = vi.fn<typeof fetch>();

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
let app: Awaited<ReturnType<typeof load>>;

async function load(settings: Record<string, string> = {}) {
  setUpServer();
  for (const [name, value] of Object.entries({ ...VOICE, ...settings })) vi.stubEnv(name, value);
  vi.resetModules();
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  const [enter, consents, start, link, update, pain, ended, home, container, cookies, session, invite] = await Promise.all([
    import("@/app/api/v1/session/route"), import("@/app/api/v1/consents/route"), import("@/app/api/v1/talk/live/route"),
    import("@/app/api/voice-link/orgs/[org]/workspaces/[workspace]/apps/[slot]/url/route"), import("@/app/api/hooks/voice/update-workout/route"),
    import("@/app/api/hooks/voice/report-pain/route"), import("@/app/api/hooks/voice/call-ended/route"), import("@/app/api/v1/home/route"),
    import("@/server/container"), import("@/server/cookies"), import("@/server/session"), import("@/server/invite"),
  ]);
  return {
    enter: enter.POST, consents: consents.POST, start: start.POST, link: link.GET, update: update.POST, pain: pain.POST, ended: ended.POST, home: home.GET,
    ...container, ...cookies, ...session, ...invite,
  };
}
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  upstream.mockReset().mockImplementation(async () => Response.json({ url: "wss://voice.test/socket?ticket=one", reference_id: "ref" }));
  vi.stubGlobal("fetch", upstream);
  app = await load();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function reply(response: Response): Promise<{ status: number; body: any }> {
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const send = async (handler: Handler, cookie: string, body: unknown = {}) => reply(await handler(post("/api/v1/x", body, { cookie }), { params: Promise.resolve({}) }));
const hook = async (handler: Handler, body: object) =>
  reply(await handler(post("/api/hooks/voice/x", body, { authorization: `Bearer ${SECRET}`, origin: null }), { params: Promise.resolve({}) }));
const link = async (cookie: string, slot = "any") =>
  reply(await app.link(new Request(`${ORIGIN}/x`, { headers: { cookie } }), { params: Promise.resolve({ org: "x", workspace: "x", slot }) }));

interface Person { cookie: string; userId: string }
async function person(hasConsent = true): Promise<Person> {
  const invite = `maaya_invite=${app.seal({ inv: app.inviteMark() })}`;
  const response = await app.enter(post("/api/v1/session", { persona: "sample_beginner" }, { cookie: invite }), { params: Promise.resolve({}) });
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  if (hasConsent) await send(app.consents, cookie, { kind: "calls", granted: true });
  return { cookie, userId: (await app.getActor(new Request(ORIGIN, { headers: { cookie } }))).userId };
}
const docOf = async ({ userId }: Person): Promise<UserDoc> => (await app.getStores().store.read({ kind: "user", userId }))!;
const minutes = () => app.getStores().usage.totalMinutes();
async function talking() {
  const who = await person();
  const { status, body } = await send(app.start, who.cookie);
  expect(status).toBe(200);
  const ticket = body as VoiceTicket;
  return { ...who, ticket, call_token: ticket.agent.callToken };
}
const openOf = (doc: UserDoc) => doc.workouts.filter(({ state }) => state === "planned" || state === "confirmed");

it("gives a ticket with the facts, five minutes and no call in the document", async () => {
  const { ticket, ...who } = await talking();
  expect(ticket).toMatchObject({
    engine: "voice_agent", maxSeconds: 300,
    agent: { slot: "any", version: 3, userIdentifier: ticket.callId, variables: { user_name: "Asha", today_start: "today at 7:00 PM" } },
  });
  expect(ticket.agent.greeting.match(/\bAI\b/g)).toHaveLength(1);
  expect(ticket.agent.callToken).toMatch(/^a\.[\w-]{22}$/);
  expect(JSON.stringify(ticket)).not.toContain(who.userId);
  expect(await minutes()).toBe(5);
  expect((await docOf(who)).calls.some(({ id }) => id === ticket.callId)).toBe(false);
});

it("moves the workout and its calls, counts the real minutes and leaves no call behind", async () => {
  const { call_token, ticket, ...who } = await talking();
  const moved = await hook(app.update, { call_token, action: "move", day: "today", time: "17:00" });
  expect(moved.body).toMatchObject({ ok: true, start: "today at 5:00 PM" });
  const doc = await docOf(who);
  const workout = openOf(doc).find(({ startAt }) => startAt === "2026-12-26T11:30:00.000Z")!;
  // The call before the workout still comes, now before the new time. It was due at 6:30 PM.
  const first = doc.calls.filter(({ kind, state, workoutId }) => kind === "pre_workout" && state === "scheduled" && workoutId === workout.id);
  expect(first).toHaveLength(1);
  expect(first[0]!.dueAt < workout.startAt).toBe(true);
  expect((await hook(app.ended, { call_token, seconds: "70", pain_area: "none" })).status).toBe(204);
  expect(await minutes()).toBe(2);
  const calls = JSON.stringify((await docOf(who)).calls);
  expect(calls).not.toContain(ticket.callId);
  expect((await docOf(who)).calls.every(({ workoutId }) => workoutId !== "")).toBe(true);
});

it("a request that comes twice changes nothing the second time, and only the latest one counts", async () => {
  const { call_token, ...who } = await talking();
  const skip = () => hook(app.update, { call_token, action: "skip" });
  const one = await skip();
  const skipped = async () => (await docOf(who)).workouts.filter(({ state }) => state === "skipped").length;
  const count = await skipped();
  // Without the note of the first time, this would skip the workout of tomorrow.
  expect(await skip()).toEqual(one);
  expect(await skipped()).toBe(count);

  const other = await talking();
  const at = (time: string) => hook(app.update, { call_token: other.call_token, action: "move", day: "today", time });
  for (const time of ["16:00", "17:00", "16:00"]) expect((await at(time)).body.ok).toBe(true);
  expect(openOf(await docOf(other)).some(({ startAt }) => startAt === "2026-12-26T10:30:00.000Z")).toBe(true);
});

it("saves pain, also without the note, and also when it is only told at the end", async () => {
  const one = await talking();
  await app.getStores().notes.write(`any-talk:${one.ticket.callId}`, "not json", 60);
  expect((await hook(app.pain, { call_token: one.call_token, area: "knee", urgent: "no" })).body.ok).toBe(true);
  expect((await docOf(one)).profile!.injuries.some(({ area }) => area === "knee")).toBe(true);

  const two = await talking();
  await hook(app.ended, { call_token: two.call_token, seconds: 9999, pain_area: "wrist" });
  expect((await docOf(two)).profile!.injuries.some(({ area }) => area === "wrist")).toBe(true);
  expect(await minutes()).toBe(10);
});

it("a token that nobody was given opens nothing", async () => {
  expect((await hook(app.update, { call_token: "a.0000000000000000000000", action: "skip" })).status).toBe(404);
});

it("gives one link for each talk, and none without a talk", async () => {
  const stranger = await person();
  expect((await link(stranger.cookie)).status).toBe(404);
  const { cookie } = await talking();
  expect((await Promise.all([link(cookie), link(cookie)])).map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(upstream).toHaveBeenCalledTimes(1);
  // It is no link for a call of a workout.
  expect((await talking().then((one) => link(one.cookie, "x"))).status).toBe(404);
});

it("gives the minutes and the try back when the voice service has no link", async () => {
  const { cookie } = await talking();
  upstream.mockImplementation(async () => new Response("no", { status: 500 }));
  expect((await link(cookie)).status).toBe(502);
  expect(await minutes()).toBe(0);
  for (let i = 0; i < 4; i++) expect((await send(app.start, cookie)).status).toBe(200);
  vi.setSystemTime(Date.now() + 3_600_000);
  expect((await send(app.start, cookie)).status).toBe(200);
});

it("gives five talks a day, and none over the minutes or during another call", async () => {
  const { cookie } = await talking();
  for (let i = 0; i < 3; i++) expect((await send(app.start, cookie)).status).toBe(200);
  // Four run at the same moment, so there is no room. That refusal does not count as a try.
  const full = await send(app.start, cookie);
  expect([full.status, full.body.error.code, full.body.error.message]).toEqual([409, "CALL_BUSY", expect.stringContaining("here in the chat")]);
  vi.setSystemTime(Date.now() + 3_600_000);
  expect((await send(app.start, cookie)).status).toBe(200);
  expect((await send(app.start, cookie)).status).toBe(429);
});

it("needs the consent to calls and a session", async () => {
  const { cookie } = await person(false);
  expect((await send(app.start, cookie)).body.error.code).toBe("CONSENT_NEEDED");
  expect((await send(app.start, "")).status).toBe(401);
  expect(await minutes()).toBe(0);
});

it.each<Record<string, string>>([{ SARVAM_ANY_AGENT_ID: "" }, { SARVAM_ANY_AGENT_VERSION: "" }, { VOICE_ENABLED: "0" }, { VOICE_HOOK_SECRET: "" }])("is not offered with %j", async (settings) => {
  expect(app.canTalkLive()).toBe(true);
  app = await load(settings);
  expect(app.canTalkLive()).toBe(false);
  expect((await send(app.start, (await person()).cookie)).status).toBe(404);
});

it("does not begin while the person rests after an urgent report, and one that is on can go on", async () => {
  const { call_token, ...who } = await talking();
  await hook(app.pain, { call_token, area: "chest", urgent: "yes" });
  expect(await docOf(who)).toHaveProperty("restUntil");
  const used = await minutes();
  const { status, body } = await send(app.start, who.cookie);
  expect([status, body.error.code]).toEqual([409, "RESTING"]);
  expect(await minutes()).toBe(used);
  // Any time inside the rest is refused by the tool too.
  expect((await hook(app.update, { call_token, action: "move", in_minutes: "60" })).body.ok).toBe(false);
});
