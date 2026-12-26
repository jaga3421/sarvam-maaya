"use client";

import { GoHome, Notice } from "@/components/ui/Notice";

export default function ErrorPage() {
  return (
    <Notice title="Something went wrong on our side.">
      <p>Nothing you did. Go back to Home and try again from there.</p>
      <GoHome />
    </Notice>
  );
}
