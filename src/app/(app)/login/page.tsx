import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Banner } from "@/components/ui/Banner";
import { Door } from "@/features/login/Door";
import { InviteForm } from "@/features/login/InviteForm";
import { People } from "@/features/login/People";
import { isInvited, placeOfVisitor } from "@/server/session";

// Only the part this visitor may see is rendered, so a stranger's page holds the code form and nothing else.
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  const place = await placeOfVisitor();
  if (place) redirect(place);
  // An iPad calls itself a Mac. The page finds out the rest in the browser.
  const mayNeedInstall = /iPhone|iPod|iPad|Macintosh/.test((await headers()).get("user-agent") ?? "");
  const isDeleted = "deleted" in (await searchParams);
  return (
    <Door>
      {isDeleted && <Banner><p>Your data is deleted.</p></Banner>}
      {(await isInvited()) ? <People mayNeedInstall={mayNeedInstall} /> : <InviteForm />}
    </Door>
  );
}
