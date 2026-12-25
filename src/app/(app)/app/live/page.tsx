import { redirect } from "next/navigation";
import { Live } from "@/features/live/Live";
import { placeOfVisitor } from "@/server/session";

export default async function LivePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const place = await placeOfVisitor();
  if (place !== "/app/home") redirect(place ?? "/login");
  const { call, start, log } = await searchParams;
  return <Live callId={typeof call === "string" ? call : null} wants={log === "1" ? "log" : start === "1" ? "workout" : null} />;
}
