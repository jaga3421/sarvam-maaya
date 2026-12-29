import type { BodyArea, Equipment, Experience, PushUpVariant, WorkoutType } from '@/domain/types';

/** How to do a move: three steps and one short reminder. */
export interface HowTo { steps: [string, string, string]; cue: string }

export interface Exercise extends HowTo {
  id: string; name: string; type: WorkoutType; level: 1 | 2;
  equipment: Equipment[];                          // empty: none. Otherwise any one of these is enough. A gym has them all
  loads: BodyArea[];                               // an open injury here removes the move
  measure: 'reps' | 'hold'; eachSide: boolean;
  base: Record<Experience, [sets: number, amount: number]>;
  step: number; min: number; max: number;          // for the next target, 02 section 7.3
  variants?: ('wall' | 'knee' | 'full')[];
  formCheck?: 'push_up' | 'warrior_2' | 'curl';    // has form rules in handoff 3
  /** Where a variant is done differently, its own words. */
  byVariant?: Partial<Record<PushUpVariant, HowTo>>;
  /** For someone who has a band and no weights for this move. */
  withBand?: HowTo;
}
