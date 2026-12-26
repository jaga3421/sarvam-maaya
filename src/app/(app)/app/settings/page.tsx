import { redirect } from "next/navigation";
import { Settings } from "@/features/settings/Settings";
import { ownerOfVisitor, placeOfVisitor } from "@/server/session";

export default async function SettingsPage() {
  const place = await placeOfVisitor();
  const owner = await ownerOfVisitor();
  if (place !== "/app/home" || !owner) redirect(place ?? "/login");
  return <Settings owner={owner} />;
}
