"use client";

import { type ReactNode, useEffect, useRef } from "react";

/** A page heading that takes the focus when it appears, for a view that replaces the one that had it. */
export function FocusHeading({ children }: { children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 ref={heading} tabIndex={-1}>
      {children}
    </h1>
  );
}
