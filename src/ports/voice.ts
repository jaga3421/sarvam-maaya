import type { Id, Instant } from "@/domain/types";

/** One published version of an agent on Sarvam. */
export interface VoiceAgentRef { orgId: string; workspaceId: string; agentId: string; agentVersion: number }

/** Opens one call for whoever holds it, so `url` must never be logged or stored. The names are the ones the voice SDK reads. */
export interface VoiceLink { url: string; reference_id: string }

/** One of our calls, by the ID that we gave the service for it, and when to look for it. */
export interface PastCall { callId: Id; from: Instant; to: Instant }
/** What the agent noted, under the names of its output variables. A model filled them in, so nothing in them is trusted. */
export interface VoiceResult { interactionId: string; seconds?: number; told: Record<string, unknown> }

export interface VoiceResults {
  /** Null when the service does not know the call yet, or has nothing noted. Throws UPSTREAM without a readable answer. */
  find(agent: VoiceAgentRef, call: PastCall): Promise<VoiceResult | null>;
}

export interface VoiceLinks {
  /** Throws UPSTREAM when Sarvam gives no usable link. */
  open(agent: VoiceAgentRef): Promise<VoiceLink>;
}
