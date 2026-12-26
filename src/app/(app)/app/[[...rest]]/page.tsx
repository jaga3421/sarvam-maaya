import { notFound } from "next/navigation";

/** Every address below /app without a page of its own. Without this, Next.js shows its own page for them. */
export default function WrongAddress() {
  notFound();
}
