import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry, LogDraft } from "@/contracts/logs";
import { MOST_SETS } from "@/contracts/workouts";
import { type OpenLog, type Proposal, TALK_KEPT, TALK_TURNS, TALK_WORDS, type TalkReply, type TalkRequest } from "@/contracts/talk";
import { correctSets, dayTold, denies, isYes, namesOnlySet, withoutZeros } from "@/domain/talk-heard";
import { HURT_QUESTION, sayResting } from "@/domain/talk";
import type { BodyArea, Id, WorkoutState } from "@/domain/types";
import { LEFT_OUT } from "../home/kind-words";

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
  /** The question about pain that nobody has answered yet. It stays while other words get their answer. */
  ask: { guess: BodyArea | null; told: Told } | null;
  /** The open card with the sets, as it is now. */
  log: OpenLog | null;
  /** The moves of that card that still have no name. */
  unknown: DraftEntry[];
  /** The workouts that were saved here. An answer can come after that. */
  saved: Id[];
}
export const START: TalkState = { turns: [], step: "ready", off: null, trouble: null, ask: null, log: null, unknown: [], saved: [] };

export type TalkEvent =
  | { type: "step"; step: Step }
  /** The sound has ended. Something else can have begun meanwhile. */
  | { type: "silent" }
  | { type: "said"; words: string }
  /** Changes nothing about the microphone: these words can come while somebody talks. */
  | { type: "maaya"; text: string; moves?: Turn["moves"]; proposal?: Proposal }
  /** Her first words, which can come late. */
  | { type: "greeting"; text: string; moves?: Turn["moves"]; proposal?: Proposal }
  /** `isAsked`: the person has just said that nothing hurts. */
  | { type: "answered"; reply: TalkReply; told: Told; isAsked?: boolean }
  /** The pain is reported. `reply` is what the server made of the sets told with it, or null without an answer. */
  | { type: "reported"; reply: TalkReply | null; told: Told }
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
const WHICH_MOVE = "I did not understand which move you mean. Your sets are as they were. Say it with the move, like: squats 10, 10, 7.";
const TOO_LATE = "Your workout was saved already, without this change.";
const THANKS = "Thank you for telling me. What do you want to do now?";
const NOTHING_HURTS = "Good that nothing hurts. What do you want to do now?";

const isOpenLog = ({ card }: Turn): boolean => card?.state === "open" && card.proposal.kind === "log";
/** The oldest go first, but never the sets that are not saved. */
function keepNewest(turns: Turn[]): Turn[] {
  const tooMany = turns.length - TALK_KEPT;
  if (tooMany <= 0) return turns;
  return turns.filter((turn, i) => i >= tooMany || isOpenLog(turn));
}

/** A new card takes the place of the open one. Only new sets take the place of sets, because those are not saved yet. */
function add(state: TalkState, turn: Omit<Turn, "id" | "card">, proposal?: Proposal | null): TalkState {
  const id = (state.turns.at(-1)?.id ?? 0) + 1;
  if (!proposal) return { ...state, turns: keepNewest([...state.turns, { ...turn, id }]) };
  const isLog = proposal.kind === "log";
  const earlier = state.turns.map((one): Turn => (one.card?.state === "open" && (isLog || !isOpenLog(one)) ? { ...one, card: { ...one.card, state: "old" } } : one));
  return {
    ...state, turns: keepNewest([...earlier, { ...turn, id, card: { proposal, state: "open" as const } }]),
    ...(isLog && { log: openLogOf(proposal), unknown: proposal.entries.filter(({ exerciseId }) => exerciseId === null) }),
  };
}

/** What the server needs to understand a correction. A set without its number keeps its place, and a move without sets was taken out. */
function openLogOf({ workoutId, felt, entries }: Proposal & { kind: "log" }): OpenLog {
  return {
    workoutId, felt,
    entries: entries.flatMap(({ exerciseId, said, sets }) => {
      const known = sets.map(({ reps, holdSeconds, weightKg }) => ({
        ...(reps !== null && { reps }), ...(holdSeconds !== null && { holdSeconds }), ...(weightKg !== null && { weightKg }),
      }));
      return exerciseId ? [{ exerciseId, sets: known.length > 0 || said === "" ? known : [{}] }] : [];
    }),
  };
}

const draftOf = ({ exerciseId, sets }: OpenLog["entries"][number]): DraftEntry => ({
  exerciseId, said: "", check: false,
  sets: sets.map(({ reps = null, holdSeconds = null, weightKg = null }) => ({ reps, holdSeconds, weightKg, check: reps === null && holdSeconds === null })),
});

type LogProposal = Proposal & { kind: "log" };
const amountOf = ({ reps, holdSeconds }: DraftEntry["sets"][number]): number | null => reps ?? holdSeconds;

/**
 * The server decides the workout, the moves, the numbers and the feeling. Only the reader of the recording knows where
 * the sound was not clear, so a first card asks to check a number that the reader has marked or read as another one.
 */
function withDoubts(proposal: LogProposal, draft: LogDraft | null): LogProposal {
  return {
    ...proposal, entries: proposal.entries.map((entry) => {
      const read = entry.exerciseId && draft?.entries.find(({ exerciseId }) => exerciseId === entry.exerciseId);
      if (!read || read.sets.length === 0) return entry;
      return { ...entry, sets: entry.sets.map((set, i) => {
        const other = read.sets[i];
        return other && !other.check && amountOf(other) === amountOf(set) ? set : { ...set, check: true };
      }) };
    }),
  };
}

/** [SPEAKER] "The last one was 7" names a set of a move that is there already, and no new move. */
const NAMES_A_SET = /(?<![a-z])(?:last|first|second|third|sorry|actually|i mean)(?![a-z])/;

/**
 * The card without an answer of the model, from the reader of the recording. No set that is there gets lost. "unclear" when
 * it is a correction that fits more than one move.
 */
function readAlone({ words, draft, workoutId }: Told, log: OpenLog | null): LogProposal | "unclear" | null {
  const heard = withoutZeros(draft?.entries ?? []);
  if (!draft || heard.length === 0 || !workoutId) return null;
  const kept = log?.workoutId === workoutId ? log : null;
  const old = (kept?.entries ?? []).map(draftOf);
  const there = old.filter(({ sets }) => sets.length > 0);
  // Their numbers are only on the open card.
  const isSet = ({ exerciseId, said }: DraftEntry) =>
    exerciseId === null && there.length > 0 && NAMES_A_SET.test(words.toLowerCase()) && namesOnlySet(said, words);
  if (heard.some(isSet) && there.length > 1) return "unclear";
  const told = heard.map((entry) => (isSet(entry) ? { ...entry, exerciseId: there[0]!.exerciseId } : entry));
  const changed = old.map((entry): DraftEntry => {
    const change = told.find(({ exerciseId }) => exerciseId === entry.exerciseId);
    if (!change?.sets.length) return entry;
    const last = entry.sets.at(-1)?.weightKg ?? null;
    const sets = correctSets(entry.sets, change.sets, words, MOST_SETS)
      .map((set, i) => ({ ...set, weightKg: set.weightKg ?? (entry.sets[i] ? entry.sets[i].weightKg : last) }));
    return { ...change, sets };
  });
  const added = told.filter(({ exerciseId }) => exerciseId === null || !old.some((entry) => entry.exerciseId === exerciseId));
  return { kind: "log", workoutId, entries: [...changed, ...added], felt: draft.felt ?? kept?.felt ?? null };
}

/** The server never hears about a move without a name, so it stays on the card until somebody clears it up. */
function withUnknown(proposal: Proposal | null, { log, unknown }: TalkState): Proposal | null {
  if (proposal?.kind !== "log" || proposal.workoutId !== log?.workoutId) return proposal;
  const nameOf = ({ said }: DraftEntry) => said.trim().toLowerCase().replace(/s$/, "");
  const isSame = (one: DraftEntry, other: DraftEntry) => one.exerciseId === null && nameOf(one) === nameOf(other);
  // Said again, it is the same move with other numbers. Its name alone changes nothing.
  const entries = proposal.entries.filter((entry) => entry.sets.length > 0 || !unknown.some((one) => isSame(entry, one)));
  return { ...proposal, entries: [...entries, ...unknown.filter((one) => !entries.some((entry) => isSame(entry, one)))] };
}
const isSaved = (proposal: Proposal | null, { saved }: TalkState): boolean => proposal?.kind === "log" && saved.includes(proposal.workoutId);

/**
 * What spoken words say to the open question about pain. "yes" only opens the questions. A bare yes or no belongs to the
 * last thing that she said, so after other words of hers it is no answer to this one.
 */
export function painAnswerIn(words: string, { ask, turns }: Pick<TalkState, "ask" | "turns">): "yes" | "no" | null {
  if (!ask) return null;
  const denied = denies(words);
  if (denied === "pain") return "no";
  if (turns.findLast(({ who }) => who === "maaya")?.text !== HURT_QUESTION) return null;
  return denied === "bare" ? "no" : isYes(words) ? "yes" : null;
}

/** The draft belongs to the workout that the recording was sent for. "Yesterday I did ten" is about another one. */
export function forDay(told: Omit<Told, "history">, about: Id | null, yesterday: Id | null): Omit<Told, "history"> {
  const day = about === null && told.draft ? dayTold(told.words) : null;
  if (day === null) return told;
  return day === "yesterday" && yesterday ? { ...told, workoutId: yesterday } : { ...told, draft: null };
}

/** Two sentences about pain get one answer, and what was told with the first one is not lost. */
function together(before: Told | undefined, told: Told): Told {
  if (!before || before === told || before.words === told.words) return told;
  const { draft, workoutId } = told.draft ? told : before;
  return { words: `${before.words} ; ${told.words}`.slice(-TALK_WORDS).trim(), draft, workoutId, history: before.history };
}

/** The sets are saved. A correction that came meanwhile has made another card, and that one is over too. */
function saveLog(state: TalkState, id: number, workoutId: Id): TalkState {
  const isNewer = (turn: Turn) => turn.id !== id && isOpenLog(turn);
  const turns = state.turns.map((turn): Turn => (turn.card && (turn.id === id || isNewer(turn)) ? { ...turn, card: { ...turn.card, state: turn.id === id ? "done" : "gone" } } : turn));
  const next: TalkState = { ...state, turns, log: null, unknown: [], saved: [...state.saved, workoutId] };
  return state.turns.some(isNewer) ? add(next, { who: "maaya", text: TOO_LATE }) : next;
}

export function reduce(state: TalkState, event: TalkEvent): TalkState {
  switch (event.type) {
    // A refused microphone can be allowed again, so the button goes on working.
    case "step": return { ...state, step: event.step, trouble: null, off: state.off === "refused" ? null : state.off };
    case "silent": return state.step === "speaking" ? { ...state, step: "ready" } : state;
    case "said": return { ...add(state, { who: "you", text: event.words }), step: "thinking", trouble: null };
    case "maaya": return add(state, { who: "maaya", text: event.text, ...(event.moves?.length && { moves: event.moves }) }, event.proposal);
    case "greeting": {
      const { text, moves, proposal } = event;
      const [first] = state.turns;
      if (!first || (proposal && !state.log)) return add(state, { who: "maaya", text, ...(moves?.length && { moves }) }, proposal);
      // Somebody was faster. Her first words still go before theirs.
      return proposal ? state : { ...state, turns: [{ id: first.id - 1, who: "maaya", text, ...(moves?.length && { moves }) }, ...state.turns] };
    }
    case "answered": {
      const { reply, told, isAsked = false } = event;
      const ready: TalkState = { ...state, step: "ready", trouble: null };
      if (reply.askPain && !isAsked) {
        const guess = reply.askPain === "somewhere" ? state.ask?.guess ?? null : reply.askPain;
        return { ...add(ready, { who: "maaya", text: reply.say }), ask: { guess, told: together(state.ask?.told, told) } };
      }
      // Nobody is asked twice about the same words.
      const isAlone = reply.isDown || reply.askPain !== null;
      const alone = isAlone ? readAlone(told, state.log) : null;
      if (alone === "unclear") return add(ready, { who: "maaya", text: WHICH_MOVE });
      const made = isAlone ? alone : reply.propose?.kind === "log" && !state.log ? withDoubts(reply.propose, told.draft) : reply.propose;
      if (isSaved(made, state)) return add(ready, { who: "maaya", text: TOO_LATE });
      const text = !isAlone ? reply.say : made ? FIRST_CARD : reply.askPain ? NOTHING_HURTS : TRY_LATER;
      return add(ready, { who: "maaya", text }, withUnknown(made, state));
    }
    case "reported": {
      const { reply, told } = event;
      const ready: TalkState = { ...state, step: "ready", trouble: null };
      const isRead = reply?.propose?.kind === "log";
      // With an open card a server that changes nothing is right. Without one, what the reader found is not lost.
      const made = isRead ? reply.propose : !reply || reply.isDown || !state.log ? readAlone(told, state.log) : null;
      if (made === "unclear") return add(ready, { who: "maaya", text: WHICH_MOVE });
      if (isSaved(made, state)) return add(ready, { who: "maaya", text: TOO_LATE });
      return add(ready, { who: "maaya", text: made ? (isRead ? reply.say : FIRST_CARD) : THANKS }, withUnknown(made, state));
    }
    case "failed": return { ...state, step: "ready", trouble: event.text };
    case "off": return { ...state, step: "ready", trouble: null, off: event.why };
    case "log": return { ...state, log: event.log, unknown: event.unknown };
    case "card": {
      const card = state.turns.find(({ id }) => id === event.id)?.card;
      if (card?.proposal.kind === "log" && event.state === "done") return saveLog(state, event.id, card.proposal.workoutId);
      if (card?.state !== "open") return state;
      return {
        ...state, ...(card.proposal.kind === "log" && { log: null, unknown: [] }),
        turns: state.turns.map((turn) => (turn.id === event.id ? { ...turn, card: { ...card, state: event.state } } : turn)),
      };
    }
    case "painAnswered": return { ...state, ask: null };
    case "dropCards": return {
      ...state, step: state.step === "thinking" ? "ready" : state.step, log: null, unknown: [], turns: state.turns.map((turn) => (turn.card?.state === "open" ? { ...turn, card: { ...turn.card, state: "gone" } } : turn)),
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
export function greetingOf({ displayName, plan, restUntil }: HomeView, wants: Wants, yesterday: WorkoutView | null, hasSets: (id: Id) => boolean): Greeting {
  if (restUntil && wants !== "yesterday") return { text: `Hi ${displayName}. ${sayResting(restUntil)}`, hasChips: true };
  if (wants === null) return { text: `Hi ${displayName}. ${plan.today.leftOut ? `You finished today. ${LEFT_OUT} ` : ""}What do you want to talk about?`, hasChips: true };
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
