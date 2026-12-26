import { redirect } from "next/navigation";
import { Onboarding } from "@/features/onboarding/Onboarding";
import { SignedIn } from "@/features/SignedIn";
import { accountOfVisitor, getActor, ownerOf, placeOfVisitor } from "@/server/session";

export default async function OnboardingPage() {
  const place = await placeOfVisitor();
  if (!place) redirect("/login");
  const actor = await getActor();
  const owner = ownerOf(actor);
  const account = await accountOfVisitor();
  return <SignedIn key={owner} owner={owner} hasAccount={account?.isGuest === false}><Onboarding userId={actor.userId} hasProfile={place === "/app/home"} /></SignedIn>;
}
