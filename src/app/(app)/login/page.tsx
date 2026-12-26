import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Banner } from "@/components/ui/Banner";
import { Door } from "@/features/login/Door";
import { InviteForm } from "@/features/login/InviteForm";
import { People } from "@/features/login/People";
import { UNSAVED, UNSAVED_OUTSIDE } from "@/features/unsaved";
import { UnsavedNote } from "@/features/UnsavedNote";
import { isInvited, placeOfVisitor, signInWays } from "@/server/session";

// Only the part this visitor may see is rendered, so a stranger's page holds the code form and nothing else.
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const place = await placeOfVisitor();
  if (place) redirect(place);
  // An iPad calls itself a Mac. The page finds out the rest in the browser.
  const mayNeedInstall = /iPhone|iPod|iPad|Macintosh/.test((await headers()).get("user-agent") ?? "");
  const { problem, deleted, guest } = await searchParams;
  const isKnown = await isInvited();
  return (
    <Door>
      {deleted !== undefined && <Banner><p>Your data is deleted.</p></Banner>}
      <UnsavedNote text={isKnown ? UNSAVED : UNSAVED_OUTSIDE} isOutside />
      {isKnown
        ? <People mayNeedInstall={mayNeedInstall} ways={signInWays()} isGuest={guest !== undefined} problem={typeof problem === "string" ? problem : null} />
        : <InviteForm />}
    </Door>
  );
}
