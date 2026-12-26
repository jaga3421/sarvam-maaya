import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/voice-link/orgs/[org]/workspaces/[workspace]/apps/[slot]/url/route";
import type { Call, UserDoc } from "@/domain/types";
import { getStores } from "@/server/container";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { fullDoc } from "../contract/sample";
import { lines, ORIGIN, setUpServer } from "./setup";

const KEY = "test-key-that-must-stay-here";
const LINK = "wss://voice.test/socket?ticket=opens-one-call";
const upstream = vi.fn<typeof fetch>();

beforeEach(() => {
  setUpServer();
  for (const [name, value] of Object.entries({
    SARVAM_FAKE: "0", SARVAM_API_KEY: "test-normal-key", SARVAM_VOICE_API_KEY: KEY, LAB_ENABLED: "1", SARVAM_ORG_ID: "our org", SARVAM_WORKSPACE_ID: "our-workspace",
    SARVAM_PRE_AGENT_ID: "our-agent", SARVAM_PRE_AGENT_VERSION: "7",
  })) vi.stubEnv(name, value);
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
  upstream.mockReset();
  upstream.mockImplementation(async () => Response.json({ url: LINK, reference_id: "ref-1", internal: "hidden" }));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => vi.restoreAllMocks());

const invite = () => `maaya_invite=${seal({ inv: inviteMark() })}`;
function ask(cookie: string, headers: Record<string, string> = {}, slot = "pre"): Promise<Response> {
  const address = `${ORIGIN}/api/voice-link/orgs/evil-org/workspaces/evil-workspace/apps/${slot}/url?interaction_type=chat&version=99&extra=1`;
  const params = Promise.resolve({ org: "evil-org", workspace: "evil-workspace", slot });
  return GET(new Request(address, { headers: { cookie, ...headers } }), { params });
}
const lab = (slot?: string) => ask(invite(), { "x-lab": "1" }, slot);
const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

async function person(change: Partial<Call> = {}): Promise<{ cookie: string; doc: UserDoc }> {
  const doc = fullDoc();
  doc.calls = [{
    id: doc.calls[0]!.id, workoutId: doc.workouts[0]!.id, kind: "pre_workout", dueAt: doc.createdAt, state: "in_call",
    attempt: 1, origin: "manual", engine: "voice_agent", answeredAt: new Date().toISOString(), tokenHash: "hash-1", events: [], ...change,
  }];
  await getStores().store.create(doc);
  return { cookie: `maaya_session=${seal({ uid: doc.userId })}`, doc };
}

it("ignores the IDs and the query in the address, adds the key and returns two fields only", async () => {
  const response = await lab();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ url: LINK, reference_id: "ref-1" });

  const [address, options] = upstream.mock.calls[0]!;
  expect(address).toBe(
    "https://apps.sarvam.ai/api/app-runtime/orgs/our%20org/workspaces/our-workspace/apps/our-agent/url?interaction_type=call&version=7",
  );
  expect(options).toMatchObject({ headers: { "X-API-Key": KEY }, redirect: "error" });
  expect(options!.signal).toBeInstanceOf(AbortSignal);
  const logged = JSON.stringify(lines());
  expect(logged).not.toMatch(/voice\.test|our-agent|evil|test-key/);
});

it.each([
  ["an error with a body", async () => new Response(`bad key ${KEY}`, { status: 403 }), 403],
  ["a reply without a link", async () => Response.json({ detail: "private" }), 200],
  ["a reply that is not JSON", async () => new Response("private"), "SyntaxError"],
  ["a timeout", async () => Promise.reject(new DOMException("private", "TimeoutError")), "TimeoutError"],
])("hides %s and logs the status only", async (_, reply, status) => {
  upstream.mockImplementation(reply);
  const response = await lab();
  expect(response.status).toBe(502);
  const body = await response.text();
  expect(body).toContain('"UPSTREAM"');
  expect(body).not.toMatch(/private|test-key|403/);
  expect(lines()).toContainEqual({ upstream: "voice-link", status });
  expect(JSON.stringify(lines())).not.toMatch(/private|test-key/);
});

it("gives 10 test links a day for the whole app, and a failed one does not count", async () => {
  upstream.mockImplementationOnce(async () => new Response(null, { status: 500 }));
  expect((await lab()).status).toBe(502);
  const together = await Promise.all(Array.from({ length: 10 }, () => lab()));
  expect(together.map((response) => response.status)).toEqual(Array(10).fill(200));
  const eleventh = await lab();
  expect(eleventh.status).toBe(429);
  expect(await errorOf(eleventh)).toBe("RATE_LIMITED");
  expect(upstream).toHaveBeenCalledTimes(11);
});

it("needs the invite, the header and a known slot", async () => {
  expect(await errorOf(await ask("", { "x-lab": "1" }))).toBe("NOT_SIGNED_IN");
  expect(await errorOf(await ask(invite()))).toBe("NOT_SIGNED_IN");
  expect(await errorOf(await lab("other"))).toBe("NOT_FOUND");
  expect(upstream).not.toHaveBeenCalled();
});

it("gives a signed-in person one link for the call they just answered", async () => {
  const { cookie, doc } = await person();
  expect(await (await ask(cookie)).json()).toEqual({ url: LINK, reference_id: "ref-1" });
  const again = await ask(cookie);
  expect(again.status).toBe(409);
  expect(await errorOf(again)).toBe("CALL_CLOSED");
  expect(upstream).toHaveBeenCalledTimes(1);

  const { store } = getStores();
  const actor = { kind: "user", userId: doc.userId } as const;
  const saved = (await store.read(actor))!.calls[0]!;
  expect(saved.events).toEqual([{ at: expect.any(String), action: "link", key: "hash-1", response: {} }]);
  expect(JSON.stringify(saved)).not.toContain("voice.test");

  // Answering again makes a new token, but no second link.
  await store.update(actor, (old) => ({ doc: { ...old, calls: [{ ...saved, tokenHash: "hash-2" }] }, result: null }));
  expect((await ask(cookie)).status).toBe(409);
});

it("a link that did not come can be asked for again", async () => {
  const { cookie } = await person();
  upstream.mockImplementationOnce(async () => new Response(null, { status: 500 }));
  expect((await ask(cookie)).status).toBe(502);
  expect((await ask(cookie)).status).toBe(200);
});

it("gives 100 links a day to one address, whoever asks", async () => {
  for (let i = 0; i < 100; i++) expect((await ask((await person()).cookie)).status).toBe(200);
  const { cookie } = await person();
  expect((await ask(cookie)).status).toBe(429);
  expect((await ask(cookie, { "x-real-ip": "198.51.100.7" })).status).toBe(200);
});

it("two requests at the same moment get one link", async () => {
  const { cookie } = await person();
  const replies = await Promise.all([ask(cookie), ask(cookie)]);
  expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
});

it.each<[string, Partial<Call>, string?]>([
  ["is still ringing", { state: "ringing" }],
  ["has another engine", { engine: "scripted" }],
  ["is already connected", { connectedAt: new Date().toISOString() }],
  ["was answered over a minute ago", { answeredAt: new Date(Date.now() - 61_000).toISOString() }],
  ["was never answered", { answeredAt: undefined }],
  ["is for the other slot", { kind: "post_workout" }],
  ["is asked for with an unknown slot", {}, "x"],
])("gives no link when the call %s", async (_, change, slot) => {
  const { cookie } = await person(change);
  const response = await ask(cookie, {}, slot);
  expect(response.status).toBe(404);
  expect(upstream).not.toHaveBeenCalled();
});

it("with the fake, no call reaches the network", async () => {
  vi.stubEnv("SARVAM_FAKE", "1");
  vi.resetModules();
  const fresh = await import("@/app/api/voice-link/orgs/[org]/workspaces/[workspace]/apps/[slot]/url/route");
  const params = Promise.resolve({ org: "x", workspace: "x", slot: "pre" });
  const response = await fresh.GET(new Request(`${ORIGIN}/x`, { headers: { cookie: invite(), "x-lab": "1" } }), { params });
  expect(response.status).toBe(502);
  expect(upstream).not.toHaveBeenCalled();
});

it("says which settings are missing by name", async () => {
  vi.stubEnv("SARVAM_ORG_ID", "");
  vi.stubEnv("SARVAM_PRE_AGENT_VERSION", "seven-secret");
  vi.resetModules();
  const { voiceProblems } = await import("@/server/session");
  expect(voiceProblems("pre")).toEqual(["SARVAM_ORG_ID is missing", "SARVAM_PRE_AGENT_VERSION must be a whole number"]);
});
