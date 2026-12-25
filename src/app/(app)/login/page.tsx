import { redirect } from "next/navigation";
import { Door } from "@/features/login/Door";
import { InviteForm } from "@/features/login/InviteForm";
import { People } from "@/features/login/People";
import { isInvited, placeOfVisitor } from "@/server/session";

// Only the part this visitor may see is rendered, so a stranger's page holds the code form and nothing else.
export default async function LoginPage() {
  const place = await placeOfVisitor();
  if (place) redirect(place);
  return <Door>{(await isInvited()) ? <People /> : <InviteForm />}</Door>;
}
