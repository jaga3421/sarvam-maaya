import Link from "next/link";
import { Notice } from "@/components/ui/Notice";

export default function NotFound() {
  return (
    <Notice title="We could not find that page.">
      <p>The link may be old, or the page has moved.</p>
      <Link href="/login">Go to the start</Link>
    </Notice>
  );
}
