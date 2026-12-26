import { DomainError } from "@/domain/errors";
import { runAfter } from "@/server/after";
import { bearerOf } from "@/server/bearer";
import { openCallTicket } from "@/server/call-ticket";
import { getCallDeps } from "@/server/calls";
import { empty, route } from "@/server/http";
import { respond } from "@/services/calls";
import { endRing } from "@/services/ring";

/** Long enough for the pushes that end the ring on other devices. */
export const maxDuration = 30;

/**
 * Decline on the ringing screen of the Android app. It does the same as "Later" in the app. No page is open then, so the
 * ticket from the ring stands for the person.
 */
export const POST = route({ name: "/api/hooks/phone/decline", signedIn: false }, async ({ request }) => {
  const ticket = openCallTicket(bearerOf(request) ?? "");
  if (!ticket) throw new DomainError("NOT_SIGNED_IN");
  const { userId, callId } = ticket;
  const deps = getCallDeps();
  await respond(deps, { kind: "system", userId, reason: "ring" }, { callId, choice: "later" });
  runAfter("ring-over", () => endRing(deps, userId, callId));
  return empty();
});
