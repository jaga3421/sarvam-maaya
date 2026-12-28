import { redirect } from "next/navigation";
import { SignedIn } from "@/features/SignedIn";
import { Talk } from "@/features/talk/Talk";
import { canTalkLive, visitor } from "@/server/session";

export default async function TalkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const who = await visitor();
  if (!who) redirect("/login");
  if (who.place !== "/app/home") redirect(who.place);
  const { log } = await searchParams;
  return (
    <SignedIn key={who.owner} owner={who.owner} hasAccount={who.hasAccount}>
      <Talk owner={who.owner} wants={log === "today" || log === "yesterday" ? log : null} canCallLive={canTalkLive()} />
    </SignedIn>
  );
}
