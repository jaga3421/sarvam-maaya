import { useSyncExternalStore } from "react";
import { mayBePerson } from "./person";
import { ApiError } from "./request";

// What the server must still hear, such as the end of a call: sent one after the other and again until it confirms.
// It lives beside the pages, so moving from one to another does not stop it.

const AGAIN_MS = 3_000;
const LATER_MS = 10_000;
const QUICK_TRIES = 3;
/** Longer than this without an answer counts as trouble. */
const SLOW_MS = 3_000;

export interface Letter {
  /** The person it is about. It is never sent for anybody else. */
  owner: string;
  /** Must be safe to do twice, and must go on when the page closes (`keepalive`). */
  send: () => Promise<unknown>;
  /** The server has it. */
  onDone?: () => void;
  /** It will never be saved, because the server refused it or somebody else signed in. */
  onLost?: () => void;
}
interface Item extends Letter { tried: () => void }

/** `trying`: not saved yet. `lost`: the last one could not be saved. */
export type Trouble = "none" | "trying" | "lost";

let items: Item[] = [];
let trouble: Trouble = "none";
let isRunning = false;
let isLeaving = false;
let wake = () => {};
const listeners = new Set<() => void>();

function setTrouble(next: Trouble): void {
  if (next === trouble) return;
  trouble = next;
  listeners.forEach((tell) => tell());
}

async function attempt({ owner, send }: Item): Promise<"done" | "lost" | "later"> {
  if (!mayBePerson(owner)) return "lost";
  try {
    await send();
    return "done";
  } catch (error) {
    return error instanceof ApiError && !error.retryable ? "lost" : "later";
  }
}

async function run(): Promise<void> {
  if (isRunning) return;
  isRunning = true;
  let tries = 0;
  for (let item = items[0]; item; item = items[0]) {
    const slow = setTimeout(() => setTrouble("trying"), SLOW_MS);
    const result = await attempt(item);
    clearTimeout(slow);
    if (result === "later") {
      // Whoever waits for a first try has waited long enough, also behind another one.
      items.forEach(({ tried }) => tried());
      setTrouble("trying");
      const wait = ++tries < QUICK_TRIES ? AGAIN_MS : LATER_MS;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      continue;
    }
    tries = 0;
    items = items.filter((other) => other !== item);
    item.tried();
    if (result === "done") item.onDone?.();
    else item.onLost?.();
    if (items.length === 0) setTrouble(result === "lost" ? "lost" : "none");
  }
  isRunning = false;
}

/** Resolves after the first try or 3 seconds, whatever came of it. `isFirst` puts it before what still waits. */
export function post(letter: Letter, { isFirst = false } = {}): Promise<void> {
  return new Promise((tried) => {
    const item: Item = { ...letter, tried };
    // A server that never answers must not hold up what the person has to read next.
    setTimeout(tried, SLOW_MS);
    items = isFirst ? [item, ...items] : [...items, item];
    if (trouble === "lost") setTrouble("none");
    // A closing page has no time to wait for its turn.
    if (isLeaving) return void attempt(item);
    wake();
    void run();
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => wake());
  window.addEventListener("pagehide", () => {
    isLeaving = true;
    for (const item of items) void attempt(item);
  });
  // The browser can show a closed page again.
  window.addEventListener("pageshow", () => {
    isLeaving = false;
    void run();
  });
}

export const useTrouble = (): Trouble => useSyncExternalStore((tell) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}, () => trouble, () => "none");
