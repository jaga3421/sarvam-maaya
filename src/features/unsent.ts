import type { FinishRequest, FinishSaved, HomeView } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import { apiFor } from "./api";
import { post } from "./outbox";
import { resumeReports } from "./pain/send";
import { resumeStopped } from "./stopped";
import { mayBePerson, rememberPerson, UNSENT } from "./person";

// The end of a call holds the only copy of "How did it feel?". It is sent until the server confirms it, also by the
// next page when this one was closed too early.

interface Kept { owner: string; callId: Id; body: FinishRequest }

/** The ones that this page is already sending, with the newest try for each. */
const sending = new Map<Id, FinishRequest>();

function readKept(): Kept[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(UNSENT) ?? "[]");
    return Array.isArray(kept) ? (kept as Kept[]).filter((item) => item?.owner && item.callId && item.body) : [];
  } catch {
    return [];
  }
}
function keep(change: (kept: Kept[]) => Kept[]): void {
  try {
    const kept = change(readKept());
    if (kept.length > 0) localStorage.setItem(UNSENT, JSON.stringify(kept));
    else localStorage.removeItem(UNSENT);
  } catch { /* then it lasts as long as the page */ }
}

/** What may stay in the browser: only the chosen answers. No pain, no note and no words that were said. */
function bare({ by, seconds, outcome }: FinishRequest): FinishRequest {
  if (!outcome) return { by, seconds };
  const { decision, felt, source } = outcome;
  return { by, seconds, outcome: { ...(decision && { decision }), ...(felt && { felt }), source } };
}

export function sendFinish(owner: string, callId: Id, body: FinishRequest, onSaved?: (saved: FinishSaved) => void): void {
  // A person who has left must not leave this behind for the next one.
  if (mayBePerson(owner)) keep((kept) => [...kept.filter((item) => item.callId !== callId), { owner, callId, body: bare(body) }]);
  sending.set(callId, body);
  let saved: FinishSaved | undefined;
  const settle = () => {
    // A page that closes early can send one end before the answer arrives and one after it.
    if (sending.get(callId) !== body) return;
    sending.delete(callId);
    keep((kept) => kept.filter((item) => item.callId !== callId));
  };
  void post({
    owner,
    send: async () => void (saved = await apiFor(owner).finish(callId, body)),
    onDone() {
      settle();
      if (saved) onSaved?.(saved);
    },
    onLost: settle,
  });
}

/** Every page of a signed-in person that can follow a call does this first. */
export function resumeUnsent(owner: string, onHome?: (home: HomeView) => void): void {
  rememberPerson(owner);
  const kept = readKept();
  if (kept.some((item) => item.owner !== owner)) keep((all) => all.filter((item) => item.owner === owner));
  for (const { owner: whose, callId, body } of kept) {
    if (whose === owner && !sending.has(callId)) sendFinish(owner, callId, body, ({ home }) => onHome?.(home));
  }
  resumeReports(owner, onHome);
  resumeStopped(owner, onHome);
}
