import { redirect } from "next/navigation";
import { Settings } from "@/features/settings/Settings";
import { SignedIn } from "@/features/SignedIn";
import { accountOfVisitor, ownerOfVisitor, placeOfVisitor } from "@/server/session";

export default async function SettingsPage() {
  const place = await placeOfVisitor();
  const owner = await ownerOfVisitor();
  if (place !== "/app/home" || !owner) redirect(place ?? "/login");
  const account = await accountOfVisitor();
  return <SignedIn key={owner} owner={owner} hasAccount={account?.isGuest === false}><Settings owner={owner} account={account} /></SignedIn>;
}
