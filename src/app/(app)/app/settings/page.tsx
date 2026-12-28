import { redirect } from "next/navigation";
import { AppFrame } from "@/features/frame/AppFrame";
import { Settings } from "@/features/settings/Settings";
import { SignedIn } from "@/features/SignedIn";
import { accountOfVisitor, visitor } from "@/server/session";

export default async function SettingsPage() {
  const who = await visitor();
  if (!who) redirect("/login");
  if (who.place !== "/app/home") redirect(who.place);
  const account = await accountOfVisitor();
  return (
    <SignedIn key={who.owner} owner={who.owner} hasAccount={who.hasAccount}>
      <AppFrame here="settings" name={who.name} isDemo={who.isDemo} hasAccount={who.hasAccount}><Settings owner={who.owner} account={account} /></AppFrame>
    </SignedIn>
  );
}
