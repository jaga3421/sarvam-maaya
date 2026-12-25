"use client";

import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";

export default function ErrorPage() {
  return (
    <Notice title="Something went wrong on our side.">
      <p>Nothing you did. Give it a moment and try again.</p>
      <Button onClick={() => window.location.reload()}>Try again</Button>
    </Notice>
  );
}
