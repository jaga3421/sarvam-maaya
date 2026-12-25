/** One published version of an agent on Sarvam. */
export interface VoiceAgentRef { orgId: string; workspaceId: string; agentId: string; agentVersion: number }

/** Opens one call for whoever holds it, so `url` must never be logged or stored. The names are the ones the voice SDK reads. */
export interface VoiceLink { url: string; reference_id: string }

export interface VoiceLinks {
  /** Throws UPSTREAM when Sarvam gives no usable link. */
  open(agent: VoiceAgentRef): Promise<VoiceLink>;
}
