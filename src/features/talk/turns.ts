import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry, LogDraft } from "@/contracts/logs";
import { type OpenLog, type Proposal, TALK_KEPT, TALK_TURNS, type TalkReply, type TalkRequest } from "@/contracts/talk";
import type { BodyArea, Id, WorkoutState } from "@/domain/types";

// What the chat shows, and what one answer of the server changes in it. The microphone and the sound are in useTalk.ts.

/** `old`: a newer card took its place. `gone`: the person said no. */
export type CardState = "open" | "old" | "done" | "gone";
export interface Turn {
  id: number; who: "you" | "maaya"; text: string;
  moves?: { name: string; target: string }[];
  card?: { proposal: Proposal; state: CardState };
}
export type Step = "ready" | "opening" | "recording" | "hearing" | "thinking" | "speaking";
export type Off = "refused" | "noRecorder" | "today";
/** What the person has said, and what the first reader found in it. */
export interface Told {
  words: string; draft: LogDraft | null; workoutId: Id | null;
  /** What was said before these words. */
  history: TalkRequest["history"];
}

export interface TalkState {
  turns: Turn[];
  step: Step;
  /** Why there is no microphone any more. */
  off: Off | null;
  /** The last request did not work. It can be sent again. */
  trouble: string | null;
  /** The question about pain that nobody has answered yet. */
  ask: { guess: BodyArea | null; told: Told } | null;
  /** The open card with the sets, as it is now. */
  log: OpenLog | null;
  /** The moves of that card that still have no name. */
  unknown: DraftEntry[];
}
export const START: TalkState = { turns: [], step: "ready", off: null, trouble: null, ask: null, log: null, unknown: [] };

export type TalkEvent =
  | { type: "step"; step: Step }
  /** The sound has ended. Something else can have begun meanwhile. */
  | { type: "silent" }
  | { type: "said"; words: string }
  | { type: "maaya"; text: string; moves?: Turn["moves"]; proposal?: Proposal }
  | { type: "answered"; reply: TalkReply; told: Told }
  | { type: "failed"; text: string }
  | { type: "off"; why: Off }
  | { type: "log"; log: OpenLog; unknown: DraftEntry[] }
  | { type: "card"; id: number; state: "done" | "gone" }
  | { type: "painAnswered" }
  /** After an urgent report nothing is logged. */
  | { type: "dropCards" };

export const NOT_HEARD = "I did not hear you. Please say it again.";
export const FIRST_CARD = "Here is what I heard. Is this right?";
const TRY_LATER = "I am a bit slow right now. Please try again in a moment.";

function add(state: TalkState, turn: Omit<Turn, "id" | "card">, proposal?: Proposal | null): TalkState {
  const id = (state.turns.at(-1)?.id ?? 0) + 1;
  if (!proposal) return { ...state, turns: [...state.turns, { ...turn, id }].slice(-TALK_KEPT) };
  const earlier = state.turns.map((one): Turn => (one.card?.state === "open" ? { ...one, card: { ...one.card, state: "old" } } : one));
  return {
    ...state, turns: [...earlier, { ...turn, id, card: { proposal, state: "open" as const } }].slice(-TALK_KEPT),
    log: proposal.kind === "log" ? openLogOf(proposal) : null,
    unknown: proposal.kind === "log" ? proposal.entries.filter(({ exerciseId }) => exerciseId === null) : [],
  };
}

/** What the server needs to understand a correction. A set without a number says nothing yet. */
function openLogOf({ workoutId, felt, entries }: Proposal & { kind: "log" }): OpenLog {
  return {
    workoutId, felt,
    entries: entries.flatMap(({ exerciseId, sets }) => {
      const known = sets.flatMap(({ reps, holdSeconds, weightKg }) => (reps === null && holdSeconds === null ? [] : [{
        ...(reps !== null && { reps }), ...(holdSeconds !== null && { holdSeconds }), ...(weightKg !== null && { weightKg }),
      }]));
      return exerciseId && known.length > 0 ? [{ exerciseId, sets: known }] : [];
    }),
  };
}

const draftOf = ({ exerciseId, sets }: OpenLog["entries"][number]): DraftEntry => ({
  exerciseId, said: "", check: false,
  sets: sets.map(({ reps = null, holdSeconds = null, weightKg = null }) => ({ reps, holdSeconds, weightKg, check: false })),
});

/**
 * The card of an answer. The first one shows what the reader of the recording found, because that one is tested. Without
 * an answer of the model it is also the only one there is, and then the moves that it does not name stay.
 */
function proposalOf(reply: TalkReply, draft: LogDraft | null, workoutId: Id | null, log: OpenLog | null): Proposal | null {
  const isLog = reply.isDown || reply.propose?.kind === "log";
  if (!isLog || !draft?.entries.length || !workoutId || (log && !reply.isDown)) return reply.propose;
  const kept = log?.workoutId === workoutId ? log : null;
  const others = (kept?.entries ?? []).filter(({ exerciseId }) => !draft.entries.some((one) => one.exerciseId === exerciseId));
  const felt = draft.felt ?? (reply.propose?.kind === "log" ? reply.propose.felt : null) ?? kept?.felt ?? null;
  return { kind: "log", workoutId, entries: [...others.map(draftOf), ...draft.entries], felt };
}

export function reduce(state: TalkState, event: TalkEvent): TalkState {
  switch (event.type) {
    case "step": return { ...state, step: event.step, trouble: null };
    case "silent": return state.step === "speaking" ? { ...state, step: "ready" } : state;
    case "said": return { ...add(state, { who: "you", text: event.words }), step: "thinking", trouble: null };
    case "maaya": return { ...add(state, { who: "maaya", text: event.text, ...(event.moves?.length && { moves: event.moves }) }, event.proposal), step: "ready" };
    case "answered": {
      const { reply, told } = event;
      const ready: TalkState = { ...state, step: "ready", trouble: null, ask: null };
      if (reply.askPain) {
        const guess = reply.askPain === "somewhere" ? null : reply.askPain;
        return { ...add(ready, { who: "maaya", text: reply.say }), ask: { guess, told } };
      }
      const made = proposalOf(reply, told.draft, told.workoutId, state.log);
      // The server never hears about a move without a name, so it stays here until somebody clears it up.
      const proposal = made?.kind === "log" && made.workoutId === state.log?.workoutId ? { ...made, entries: [...made.entries, ...state.unknown] } : made;
      const text = !reply.isDown ? reply.say : proposal ? FIRST_CARD : TRY_LATER;
      return add(ready, { who: "maaya", text }, proposal);
    }
    case "failed": return { ...state, step: "ready", trouble: event.text };
    case "off": return { ...state, step: "ready", trouble: null, off: event.why };
    case "log": return { ...state, log: event.log, unknown: event.unknown };
    case "card": {
      const card = state.turns.find(({ id }) => id === event.id)?.card;
      if (card?.state !== "open") return state;
      return {
        ...state, ...(card.proposal.kind === "log" && { log: null, unknown: [] }),
        turns: state.turns.map((turn) => (turn.id === event.id ? { ...turn, card: { ...card, state: event.state } } : turn)),
      };
    }
    case "painAnswered": return { ...state, ask: null };
    case "dropCards": return {
      ...state, log: null, unknown: [], turns: state.turns.map((turn) => (turn.card?.state === "open" ? { ...turn, card: { ...turn.card, state: "gone" } } : turn)),
    };
  }
}

const CARD_NAMES: Record<Proposal["kind"], string> = { log: "your sets", move: "move your workout", skip: "skip the workout", call: "a call" };

/** How much of the talk goes with a request. */
export const historyOf = (turns: readonly Turn[]): TalkRequest["history"] =>
  turns.slice(-TALK_TURNS)
    .map(({ who, text, card }) => ({ who, text: (card ? `${text} [card: ${CARD_NAMES[card.proposal.kind]}]` : text).slice(0, 400) }));

export const isOpen = (state: WorkoutState): boolean => ["planned", "confirmed", "in_progress"].includes(state);

export type Wants = "today" | "yesterday" | null;
const SAVED_ALREADY = "This workout is saved already. What else can I do?";

interface Greeting { text: string; moves?: Turn["moves"]; proposal?: Proposal; hasChips: boolean }

/** Her first words. `hasSets`: the guided workout on this device has counted some already. */
export function greetingOf({ displayName, plan }: HomeView, wants: Wants, yesterday: WorkoutView | null, hasSets: (id: Id) => boolean): Greeting {
  if (wants === null) return { text: `Hi ${displayName}. What do you want to talk about?`, hasChips: true };
  const workout = wants === "today" ? plan.today.workout : yesterday;
  if (!workout) return { text: wants === "yesterday" ? SAVED_ALREADY : "There is no workout to log today. What else can I do?", hasChips: true };
  if (wants === "today" && !isOpen(workout.state)) {
    return { text: workout.state === "done" ? SAVED_ALREADY : "There is no workout to log today. What else can I do?", hasChips: true };
  }
  if (hasSets(workout.id)) {
    return { text: "You have these sets already. Is something missing?", proposal: { kind: "log", workoutId: workout.id, entries: [], felt: null }, hasChips: false };
  }
  return { text: wants === "today" ? `Well done, ${displayName}. Tell me what you did.` : "Tell me what you did yesterday.", moves: workout.moves, hasChips: false };
}
