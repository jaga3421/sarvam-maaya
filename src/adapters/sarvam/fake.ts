import { DomainError } from "@/domain/errors";
import type { VoiceLinks } from "@/ports/voice";

// Used when SARVAM_FAKE is 1. Nothing here reaches the network.

export const fakeVoiceLinks: VoiceLinks = {
  open: async () => {
    throw new DomainError("UPSTREAM");
  },
};
