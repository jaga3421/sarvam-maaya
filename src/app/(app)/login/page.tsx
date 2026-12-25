import { Door } from "@/features/login/Door";
import { InviteForm } from "@/features/login/InviteForm";
import { Welcome } from "@/features/login/Welcome";
import { isInvited } from "@/server/session";

// Only the part this visitor may see is rendered, so a stranger's page holds the code form and nothing else.
export default async function LoginPage() {
  return <Door>{(await isInvited()) ? <Welcome /> : <InviteForm />}</Door>;
}
