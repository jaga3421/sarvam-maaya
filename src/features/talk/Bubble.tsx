import type { ReactNode } from "react";

/** One thing that was said. Plain until it gets its look. */
export function Bubble({ who, children, isWaiting = false }: { who: "you" | "maaya"; children: ReactNode; isWaiting?: boolean }) {
  return <div data-who={who} aria-busy={isWaiting || undefined}>{children}</div>;
}
