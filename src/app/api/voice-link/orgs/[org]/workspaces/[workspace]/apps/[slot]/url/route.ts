import { DomainError } from "@/domain/errors";
import { getVoiceConfig } from "@/server/config";
import { getDeps, getStores } from "@/server/container";
import { json, route } from "@/server/http";
import { canOpenLab, getActor } from "@/server/session";
import { getVoiceLinks } from "@/server/voice";
import { claimVoiceLink } from "@/services/voice-link";

// The voice SDK builds this address itself. Only the slot is read from it: our own settings name the agent.

const LAB_LINKS = 10;
const DAY_SECONDS = 24 * 60 * 60;

export const GET = route(
  { name: "/api/voice-link/orgs/{o}/workspaces/{w}/apps/{a}/url", signedIn: false },
  async ({ request, params: { slot } }) => {
    // The test page needs no call and no session.
    const isLab = request.headers.get("x-lab") === "1" && (await canOpenLab(request));
    const actor = isLab ? null : await getActor(request);
    if (slot !== "pre" && slot !== "post") throw new DomainError("NOT_FOUND");

    if (actor) {
      await claimVoiceLink(getDeps(), actor, slot);
      return json(await getVoiceLinks().open(getVoiceConfig(slot)));
    }

    const agent = getVoiceConfig(slot);
    const { rate } = getStores();
    if ((await rate.hit("lab-voice", "app", DAY_SECONDS)) > LAB_LINKS) throw new DomainError("RATE_LIMITED");
    try {
      return json(await getVoiceLinks().open(agent));
    } catch (error) {
      // No link was given, so a wrong setting does not use up the day.
      await rate.undo("lab-voice", "app");
      throw error;
    }
  },
);
