import { redirect } from "next/navigation";
import { Settings } from "@/features/settings/Settings";
import { SignedIn } from "@/features/SignedIn";
import { ownerOfVisitor, placeOfVisitor } from "@/server/session";

export default async function SettingsPage() {
  const place = await placeOfVisitor();
  const owner = await ownerOfVisitor();
  if (place !== "/app/home" || !owner) redirect(place ?? "/login");
  return <SignedIn key={owner} owner={owner}><Settings owner={owner} /></SignedIn>;
}
