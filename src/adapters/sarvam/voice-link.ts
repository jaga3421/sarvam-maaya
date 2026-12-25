import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { VoiceLinks } from "@/ports/voice";

const TIMEOUT_MS = 8_000;
const Reply = z.object({ url: z.url(), reference_id: z.string().min(1) });

/** Only what went wrong. Never the reply, the address or the key. */
function refuse(status: number | string): never {
  console.error(JSON.stringify({ upstream: "voice-link", status }));
  throw new DomainError("UPSTREAM");
}

/** Asks Sarvam for an address that opens one call. The key goes in a header and stays on the server. */
export const sarvamVoiceLinks = (apiKey: string): VoiceLinks => ({
  async open({ orgId, workspaceId, agentId, agentVersion }) {
    const [org, workspace, agent] = [orgId, workspaceId, agentId].map(encodeURIComponent);
    const address = `https://apps.sarvam.ai/api/app-runtime/orgs/${org}/workspaces/${workspace}/apps/${agent}/url?interaction_type=call&version=${agentVersion}`;
    let status: number;
    let body: unknown;
    try {
      const response = await fetch(address, {
        headers: { "X-API-Key": apiKey },
        cache: "no-store",
        // A redirect would send the key along to the new address.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      body = response.ok ? await response.json() : null;
    } catch (error) {
      return refuse(error instanceof Error ? error.name : "unknown");
    }
    const reply = Reply.safeParse(body);
    // zod drops every other field.
    return reply.success ? reply.data : refuse(status);
  },
});
