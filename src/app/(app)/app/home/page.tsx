import { redirect } from "next/navigation";
import { AppFrame } from "@/features/frame/AppFrame";
import { Home } from "@/features/home/Home";
import { SignedIn } from "@/features/SignedIn";
import { visitor } from "@/server/session";

export default async function HomePage() {
  const who = await visitor();
  if (!who) redirect("/login");
  if (who.place !== "/app/home") redirect(who.place);
  return (
    <SignedIn key={who.owner} owner={who.owner} hasAccount={who.hasAccount}>
      <AppFrame here="home" name={who.name} isDemo={who.isDemo} hasAccount={who.hasAccount}><Home owner={who.owner} /></AppFrame>
    </SignedIn>
  );
}
