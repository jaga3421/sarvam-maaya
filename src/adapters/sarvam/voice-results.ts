import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { VoiceResults } from "@/ports/voice";

const TIMEOUT_MS = 8_000;
const MOST_REPLY = 500_000;
/** The output variables of the two agents that call. The others hold what we told the agent, and the token of the call. */
const NAMES = ["decision", "feeling", "felt", "pain_area", "question"];

const Reply = z.object({ items: z.array(z.object({
  interaction_id: z.string(), user_identifier: z.string().nullish(), duration_in_seconds: z.number().nullish(),
  agent_variables: z.record(z.string(), z.unknown()).nullish(),
})) });

/** Only what went wrong. Never the reply, the address or the key. */
function refuse(status: number | string): never {
  console.error(JSON.stringify({ upstream: "voice-results", status }));
  throw new DomainError("UPSTREAM");
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Asks the voice service what its agent noted about one call. It never asks for the words. */
export const sarvamVoiceResults = (apiKey: string): VoiceResults => ({
  async find({ orgId, workspaceId, agentId }, { callId, from, to }) {
    const [org, workspace, agent] = [orgId, workspaceId, agentId].map(encodeURIComponent);
    const query = new URLSearchParams({
      start_datetime: from, end_datetime: to, limit: "5",
      filter_conditions: JSON.stringify([{ field: "user_identifier", operator: "equals", value: callId }]),
    });
    let status: number;
    let body: unknown;
    try {
      const response = await fetch(`https://apps.sarvam.ai/api/analytics/v1/${org}/${workspace}/${agent}/interactions?${query}`, {
        headers: { "X-API-Key": apiKey }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      const text = response.ok ? await response.text() : "";
      body = text.length > MOST_REPLY ? null : parse(text);
    } catch (error) {
      return refuse(error instanceof Error ? error.name : "unknown");
    }
    const reply = Reply.safeParse(body);
    if (!reply.success) return refuse(status === 200 ? "unreadable reply" : status);
    // Looked at again here: what another person said must never end up in this call.
    const found = reply.data.items.find((item) => item.user_identifier === callId);
    const told = Object.fromEntries(NAMES.flatMap((name) => {
      const value = found?.agent_variables?.[name];
      return value === undefined || value === null ? [] : [[name, value]];
    }));
    if (!found || Object.keys(told).length === 0) return null;
    const seconds = found.duration_in_seconds;
    return { interactionId: found.interaction_id, ...(typeof seconds === "number" && { seconds }), told };
  },
});
