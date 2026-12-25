import { useEffect, useState } from "react";

/** Longer than the time between the two taps of a double tap. */
const SETTLE_MS = 600;

/**
 * False for a moment after `view` changes. A second tap was meant for the button that was there before, so whatever
 * takes its place ignores taps until then.
 */
export function useSettled(view: string): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(view), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [view]);
  return settled === view;
}
