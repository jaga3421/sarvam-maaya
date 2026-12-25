import { redirect } from "next/navigation";
import { Onboarding } from "@/features/onboarding/Onboarding";
import { getActor, placeOfVisitor } from "@/server/session";

export default async function OnboardingPage() {
  const place = await placeOfVisitor();
  if (!place) redirect("/login");
  const { userId } = await getActor();
  return <Onboarding userId={userId} hasProfile={place === "/app/home"} />;
}
