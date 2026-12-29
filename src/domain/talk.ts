import type { Felt, Id, LocalTime } from './types';
import type { DraftEntry } from './voice-note';

export const TALK_WORDS = 600;
/** How much of the talk goes with each request. */
export const TALK_TURNS = 8;
/** Bubbles kept on the page. */
export const TALK_KEPT = 40;
/** The one question about pain. */
export const HURT_QUESTION = 'Did something hurt?';
/** The one answer about training while somebody rests after an urgent report. No model writes it. `until` is such as "tomorrow at 7:00 PM". */
export const sayResting = (until: string): string => `You are resting until ${until}, so there is no workout before that. Ask a doctor before you train again.`;

/**
 * The open card with the sets, sent back so that "no, the last one was 7" can be understood. A set without its number was
 * said, but the number was not clear. A move without any set was taken out by hand.
 */
export interface OpenLog {
  workoutId: Id; felt: Felt | null;
  entries: { exerciseId: string; sets: { reps?: number; holdSeconds?: number; weightKg?: number }[] }[];
}

/** What Maaya offers to do. Nothing happens until the person says yes. */
export type Proposal =
  /** The full new state of the card. */
  | { kind: 'log'; workoutId: Id; entries: DraftEntry[]; felt: Felt | null }
  /** `when` is such as "tomorrow at 7:00 AM". */
  | { kind: 'move'; workoutId: Id; to: { day: 'today' | 'tomorrow'; time: LocalTime }; when: string }
  | { kind: 'skip'; workoutId: Id }
  | { kind: 'call'; call: 'pre_workout' | 'post_workout' };
