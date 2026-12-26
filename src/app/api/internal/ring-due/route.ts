import { DomainError } from "@/domain/errors";
import { runAfter } from "@/server/after";
import { hasBearer } from "@/server/bearer";
import { getConfig } from "@/server/config";
import { getDeps, getStores } from "@/server/container";
import { describe, json, route } from "@/server/http";
import { getTimerLanguageDeps } from "@/server/language";
import { prepareLine, prepareTips } from "@/services/language";
import { ringDue } from "@/services/ring";

/** Long enough for all pushes of one minute, also when a push service is slow. */
export const maxDuration = 60;

const name = "/api/internal/ring-due";

/** The timer calls this every minute. Two calls at once are safe. There is no secret unless RING=cron, so then it is always 401. */
export const POST = route({ name, signedIn: false }, async ({ request }) => {
  if (!hasBearer(request, getConfig().cronSecret)) throw new DomainError("NOT_SIGNED_IN");
  const done = await ringDue({ ...getDeps(), due: getStores().due }, (error) =>
    console.error(JSON.stringify({ route: name, person: "failed", ...describe(error) })),
  // Beside the ring, which never waits for it.
  (userId, callId) => {
    runAfter("coach-line", () => prepareLine(getTimerLanguageDeps(), userId, callId));
    runAfter("tips", () => prepareTips(getTimerLanguageDeps(), userId, callId));
  });
  return json(done);
});
