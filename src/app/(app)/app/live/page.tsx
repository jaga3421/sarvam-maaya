import { redirect } from "next/navigation";
import { Live } from "@/features/live/Live";
import { SignedIn } from "@/features/SignedIn";
import { ownerOfVisitor, placeOfVisitor } from "@/server/session";

export default async function LivePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const place = await placeOfVisitor();
  const owner = await ownerOfVisitor();
  if (place !== "/app/home" || !owner) redirect(place ?? "/login");
  const { call, start, log } = await searchParams;
  const wants = log === "yesterday" ? "yesterday" : log === "1" ? "log" : start === "1" ? "workout" : null;
  return <SignedIn key={owner} owner={owner}><Live owner={owner} callId={typeof call === "string" ? call : null} wants={wants} /></SignedIn>;
}
