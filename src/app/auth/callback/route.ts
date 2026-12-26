import { DomainError } from "@/domain/errors";
import { finishSignIn } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getDeps } from "@/server/container";
import { describe, route } from "@/server/http";
import { countForAddress, countNewPerson } from "@/server/limits";
import { isInvited } from "@/server/session";
import { openPerson } from "@/services/session";

/** Only paths of our own, written here. Nothing from the address of the request is ever used as a place to go. */
const go = (path: "/login" | "/login?problem=sign-in" | "/login?problem=limit" | "/app/home" | "/app/onboarding"): Response =>
  new Response(null, { status: 303, headers: { Location: path } });

/** Where Google's sign-in comes back. */
export const GET = route({ name: "/auth/callback", signedIn: false }, async ({ request }) => {
  const { supabase } = getConfig();
  if (!supabase?.hasGoogle || !(await isInvited(request))) return go("/login");
  try {
    const { searchParams } = new URL(request.url);
    const code = searchParams.get("code");
    const visitor = code ? await finishSignIn(supabase, code, searchParams.get("sb_flow_id")) : null;
    if (!visitor) return go("/login?problem=sign-in");
    const { next } = await openPerson(getDeps(), { kind: "user", userId: visitor.userId }, { kind: "real" }, async () => {
      await countForAddress(request, "sessions");
      await countNewPerson();
    });
    return go(next);
  } catch (error) {
    if (error instanceof DomainError && error.code === "RATE_LIMITED") return go("/login?problem=limit");
    console.error(JSON.stringify({ route: "/auth/callback", ...describe(error) }));
    return go("/login?problem=sign-in");
  }
});
