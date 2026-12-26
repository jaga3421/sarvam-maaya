import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Door } from "@/features/login/Door";
import { InviteForm } from "@/features/login/InviteForm";
import { People } from "@/features/login/People";
import { isInvited, placeOfVisitor, signInWays } from "@/server/session";

// Only the part this visitor may see is rendered, so a stranger's page holds the code form and nothing else.
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ problem?: string | string[] }> }) {
  const place = await placeOfVisitor();
  if (place) redirect(place);
  // An iPad calls itself a Mac. The page finds out the rest in the browser.
  const mayNeedInstall = /iPhone|iPod|iPad|Macintosh/.test((await headers()).get("user-agent") ?? "");
  if (!(await isInvited())) return <Door><InviteForm /></Door>;
  const { problem } = await searchParams;
  return <Door><People mayNeedInstall={mayNeedInstall} ways={signInWays()} problem={typeof problem === "string" ? problem : null} /></Door>;
}
