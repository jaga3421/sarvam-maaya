import { redirect } from "next/navigation";
import { Onboarding } from "@/features/onboarding/Onboarding";
import { SignedIn } from "@/features/SignedIn";
import { accountOfVisitor, canTalkLive, getActor, ownerOf, placeOfVisitor } from "@/server/session";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ again?: string | string[] }> }) {
  const place = await placeOfVisitor();
  if (!place) redirect("/login");
  const actor = await getActor();
  const owner = ownerOf(actor);
  const account = await accountOfVisitor();
  const hasProfile = place === "/app/home";
  const isAgain = hasProfile && (await searchParams).again === "1";
  return (
    <SignedIn key={owner} owner={owner} hasAccount={account?.isGuest === false}>
      <Onboarding key={String(isAgain)} owner={owner} hasProfile={hasProfile} isAgain={isAgain} canCallLive={canTalkLive()} />
    </SignedIn>
  );
}
