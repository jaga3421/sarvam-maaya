import type { Viewport } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Banner } from "@/components/ui/Banner";
import { Front } from "@/features/login/Front";
import { InviteForm } from "@/features/login/InviteForm";
import { People } from "@/features/login/People";
import { UNSAVED, UNSAVED_OUTSIDE } from "@/features/unsaved";
import { UnsavedNote } from "@/features/UnsavedNote";
import { isInvited, placeOfVisitor, signInWays } from "@/server/session";

// The bar of the phone above the picture has the colour of the picture.
export const viewport: Viewport = { themeColor: "#ffb300" };

// Only the part this visitor may see is rendered, so a stranger's page holds the code form and nothing else.
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const place = await placeOfVisitor();
  if (place) redirect(place);
  // An iPad calls itself a Mac. The page finds out the rest in the browser.
  const mayNeedInstall = /iPhone|iPod|iPad|Macintosh/.test((await headers()).get("user-agent") ?? "");
  const { deleted, demo, guest } = await searchParams;
  const isKnown = await isInvited();
  return (
    <Front>
      {deleted !== undefined && <Banner><p>Your data is deleted.</p></Banner>}
      <UnsavedNote text={isKnown ? UNSAVED : UNSAVED_OUTSIDE} isOutside />
      {isKnown
        ? <People mayNeedInstall={mayNeedInstall} ways={signInWays()} isDemo={(demo ?? guest) !== undefined} />
        : <InviteForm />}
    </Front>
  );
}
