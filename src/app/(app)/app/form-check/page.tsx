import { redirect } from "next/navigation";
import { AppFrame } from "@/features/frame/AppFrame";
import { FormCheck } from "@/features/frame/FormCheck";
import { SignedIn } from "@/features/SignedIn";
import { visitor } from "@/server/session";

export default async function FormCheckPage() {
  const who = await visitor();
  if (!who) redirect("/login");
  if (who.place !== "/app/home") redirect(who.place);
  return (
    <SignedIn key={who.owner} owner={who.owner} hasAccount={who.hasAccount}>
      <AppFrame here="form-check" name={who.name} isDemo={who.isDemo} hasAccount={who.hasAccount}><FormCheck /></AppFrame>
    </SignedIn>
  );
}
