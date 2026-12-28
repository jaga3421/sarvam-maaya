import { DomainError } from "@/domain/errors";
import { getVoiceConfig } from "@/server/config";
import { getStores } from "@/server/container";
import { json, route } from "@/server/http";
import { countForAddress } from "@/server/limits";
import { canOpenLab, getActor } from "@/server/session";
import { getLiveTalkDeps, openVoiceLink } from "@/server/voice";
import { countToday } from "@/services/daily";
import { claimLiveTalk, dropLiveTalk } from "@/services/talk-live";
import { claimVoiceLink, isVoiceSlot, unclaimVoiceLink } from "@/services/voice-link";

// The voice SDK builds this address itself. Only the slot is read from it: our own settings name the agent.

const LAB_LINKS = 10;

export const GET = route(
  { name: "/api/voice-link/orgs/{o}/workspaces/{w}/apps/{a}/url", signedIn: false },
  async ({ request, params: { slot } }) => {
    // The test page needs no call and no session.
    const isLab = request.headers.get("x-lab") === "1" && (await canOpenLab(request));
    const actor = isLab ? null : await getActor(request);
    if (!isVoiceSlot(slot)) throw new DomainError("NOT_FOUND");

    if (actor) {
      // A missing setting must not use up the one link of the call.
      getVoiceConfig(slot);
      const counted = await countForAddress(request, "voiceLinks");
      try {
        const live = getLiveTalkDeps();
        const callId = slot === "any" ? await claimLiveTalk(live, actor) : await claimVoiceLink(live, actor, slot);
        try {
          return json(await openVoiceLink(slot));
        } catch (error) {
          await (slot === "any" ? dropLiveTalk(live, actor, callId) : unclaimVoiceLink(live, actor, callId));
          throw error;
        }
      } catch (error) {
        await counted.undo();
        throw error;
      }
    }

    getVoiceConfig(slot);
    const counted = await countToday(getStores().rate, "lab-voice", "app", LAB_LINKS);
    try {
      return json(await openVoiceLink(slot));
    } catch (error) {
      // No link was given, so a wrong setting does not use up the day.
      await counted.undo();
      throw error;
    }
  },
);
