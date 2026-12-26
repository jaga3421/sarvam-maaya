import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sarvamVoiceResults } from "@/adapters/sarvam/voice-results";

const AGENT = { orgId: "org", workspaceId: "space", agentId: "agent/1", agentVersion: 4 };
const CALL = { callId: "the-call", from: "2026-12-26T03:20:00.000Z", to: "2026-12-26T03:44:00.000Z" };
const ITEM = {
  interaction_id: "20261226/abc", user_identifier: "the-call", duration_in_seconds: 75, user_contact: "+91 private",
  agent_variables: { felt: "hard", pain_area: "none", question: "", user_name: "Asha", call_token: "secret-token" },
};
const send = vi.fn<typeof fetch>();
const log = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", send.mockReset());
  vi.spyOn(console, "error").mockImplementation(log.mockReset());
});
afterEach(() => vi.unstubAllGlobals());
const find = () => sarvamVoiceResults("the-key").find(AGENT, CALL);
const reply = (items: unknown) => send.mockResolvedValueOnce(Response.json({ items, total: 1 }));

it("asks for the one call, and keeps only what the agent noted", async () => {
  reply([ITEM]);
  expect(await find()).toStrictEqual({ interactionId: "20261226/abc", seconds: 75, told: { felt: "hard", pain_area: "none", question: "" } });
  const [address, options] = send.mock.calls[0]!;
  const url = new URL(String(address));
  expect(url.origin + url.pathname).toBe("https://apps.sarvam.ai/api/analytics/v1/org/space/agent%2F1/interactions");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    start_datetime: CALL.from, end_datetime: CALL.to, limit: "5", filter_conditions: '[{"field":"user_identifier","operator":"equals","value":"the-call"}]',
  });
  expect(options).toMatchObject({ headers: { "X-API-Key": "the-key" }, redirect: "error" });
});

it.each<[string, unknown]>([
  ["no call yet", []], ["the call of somebody else", [{ ...ITEM, user_identifier: "another-call" }]], ["a call of nobody", [{ ...ITEM, user_identifier: null }]],
  ["nothing noted yet", [{ ...ITEM, agent_variables: null }]], ["only our own facts", [{ ...ITEM, agent_variables: { user_name: "Asha", felt: null } }]],
])("gives nothing for %s", async (_, items) => {
  reply(items);
  expect(await find()).toBeNull();
});

it.each<[string, () => unknown, unknown]>([
  ["a refusal", () => send.mockResolvedValueOnce(new Response("private words", { status: 403 })), 403],
  ["another shape", () => send.mockResolvedValueOnce(Response.json({ private: "words" })), "unreadable reply"],
  ["no connection", () => send.mockRejectedValueOnce(new TypeError("private words")), "TypeError"],
])("%s is UPSTREAM, and only the reason is logged", async (_, fail, status) => {
  fail();
  await expect(find()).rejects.toMatchObject({ code: "UPSTREAM" });
  expect(log.mock.calls).toEqual([[JSON.stringify({ upstream: "voice-results", status })]]);
});
