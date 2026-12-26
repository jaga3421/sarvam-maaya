import { useSyncExternalStore } from "react";
import type { HomeView } from "@/contracts/calls";
import type { Id, Instant } from "@/domain/types";
import { apiFor } from "./api";
import { post } from "./outbox";
import { markDropped, mayBePerson, reopenUnsaved, STOPPED } from "./person";

// Workouts that were stopped here and that the server may not know about yet. The browser keeps only which ones, and
// since when the person must rest, and never why. Until the server has closed such a workout, no page may offer it or ring for it.

interface Kept { owner: string; workoutId: Id; restFrom?: Instant }

/** What this page knows. A stopped workout never opens again, so it stays in here after it is saved. */
const known = new Map<Id, { owner: string; isMine: boolean }>();
const sending = new Set<Id>();
const listeners = new Set<() => void>();
const tellAll = () => listeners.forEach((tell) => tell());

function readKept(): Kept[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(STOPPED) ?? "[]");
    return Array.isArray(kept) ? (kept as Kept[]).filter((item) => item?.owner && item.workoutId) : [];
  } catch {
    return [];
  }
}
function keep(change: (kept: Kept[]) => Kept[]): void {
  try {
    const kept = change(readKept());
    if (kept.length > 0) localStorage.setItem(STOPPED, JSON.stringify(kept));
    else localStorage.removeItem(STOPPED);
  } catch { /* then it lasts as long as the page */ }
}

/** Remembers it before anything is sent, because the page can close at any moment. */
export function keepStopped(owner: string, workoutId: Id, restFrom: Instant): void {
  // A person who has left must not leave this behind for the next one.
  if (mayBePerson(owner)) {
    keep((kept) => [...kept.filter((item) => item.workoutId !== workoutId), { owner, workoutId, restFrom }]);
    reopenUnsaved();
  }
  known.set(workoutId, { owner, isMine: true });
  tellAll();
}

/** The server has closed it, or will never take it. */
export function settleStopped(workoutId: Id): void {
  keep((kept) => kept.filter((item) => item.workoutId !== workoutId));
  tellAll();
}

export function sendStop(owner: string, workoutId: Id, restFrom?: Instant, onSaved?: (home: HomeView) => void): void {
  if (sending.has(workoutId)) return;
  sending.add(workoutId);
  let home: HomeView | undefined;
  const settle = () => {
    sending.delete(workoutId);
    settleStopped(workoutId);
  };
  void post({
    owner,
    send: async () => void ({ home } = await apiFor(owner).stop(workoutId, restFrom)),
    onDone() {
      settle();
      if (home) onSaved?.(home);
    },
    onLost(error) {
      // The same person may sign in again, and then the next page sends it.
      if (error?.code === "NOT_SIGNED_IN") return void sending.delete(workoutId);
      if (error?.code === "OTHER_PERSON" && readKept().some((item) => item.workoutId === workoutId)) markDropped();
      settle();
    },
  }, { isAlone: true });
}

/** Sends what an earlier page left behind. What this page keeps still has its full report on the way. */
export function resumeStopped(owner: string, onSaved?: (home: HomeView) => void): void {
  const kept = readKept();
  if (kept.some((item) => item.owner !== owner)) keep((all) => all.filter((item) => item.owner === owner));
  for (const { owner: whose, workoutId, restFrom } of kept) {
    if (whose === owner && !known.get(workoutId)?.isMine) sendStop(owner, workoutId, restFrom, onSaved);
  }
}

export const STOPPED_TITLE = "Your workout is stopped.";
export const STILL_SAVING = "We are still saving this.";

/** `mine`: stopped on this page, which has its own words for it. */
export type Stopped = "no" | "saving" | "saved" | "mine";

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  // Another tab can stop it too.
  window.addEventListener("storage", tell);
  return () => {
    listeners.delete(tell);
    window.removeEventListener("storage", tell);
  };
}

/** Whether this person has stopped the workout in this browser. */
export function useStopped(owner: string, workoutId: Id | undefined): Stopped {
  return useSyncExternalStore<Stopped>(subscribe, () => {
    if (!workoutId) return "no";
    const item = known.get(workoutId);
    if (item?.owner === owner && item.isMine) return "mine";
    if (readKept().some((other) => other.owner === owner && other.workoutId === workoutId)) {
      if (!item) known.set(workoutId, { owner, isMine: false });
      return "saving";
    }
    // Gone from the storage: this tab or another one has settled it.
    return item?.owner === owner ? "saved" : "no";
  }, () => "no");
}

/** Whether the server must still close any workout for this person. For a page that could not load the plan. */
export const useIsStopping = (owner: string): boolean =>
  useSyncExternalStore(subscribe, () => readKept().some((item) => item.owner === owner), () => false);
