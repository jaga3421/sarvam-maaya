import { useEffect, useRef } from "react";
import type { SecondReading } from "@/contracts/reading";
import type { Id } from "@/domain/types";
import { useApi } from "../useApi";

/**
 * Has the words of a note read again behind the page. Nobody waits for it and a failure stays silent: the first reading
 * is on the screen already. After `stop`, and once the page is gone, no answer arrives any more.
 */
export function useSecondLook(workoutId: Id) {
  const api = useApi();
  const running = useRef(new Set<AbortController>());
  const stop = () => {
    for (const one of running.current) one.abort();
    running.current.clear();
  };
  useEffect(() => stop, []);
  /** Null when no answer came, undefined after `stop`. */
  const look = async (note: string, isTyped = false): Promise<SecondReading | null | undefined> => {
    const mine = new AbortController();
    running.current.add(mine);
    const reading = await api.rereadNote({ workoutId, note: note.slice(0, 1_000), ...(isTyped && { isTyped: true as const }) }, mine.signal).catch(() => null);
    running.current.delete(mine);
    return mine.signal.aborted ? undefined : reading;
  };
  return { look, stop };
}
