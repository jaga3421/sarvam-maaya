import { notFound, redirect } from "next/navigation";

/** Every address below /app without a page of its own. Without this, Next.js shows its own page for them. /app itself is home. */
export default async function WrongAddress({ params }: { params: Promise<{ rest?: string[] }> }) {
  if (!(await params).rest) redirect("/app/home");
  notFound();
}
