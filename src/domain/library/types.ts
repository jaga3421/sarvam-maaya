import type { BodyArea, Equipment, Experience, WorkoutType } from '@/domain/types';

export interface Exercise {
  id: string; name: string; type: WorkoutType; level: 1 | 2;
  equipment: Equipment[];                          // empty: none. Otherwise any one of these is enough
  loads: BodyArea[];                               // an open injury here removes the move
  measure: 'reps' | 'hold'; eachSide: boolean;
  base: Record<Experience, [sets: number, amount: number]>;
  step: number; min: number; max: number;          // for the next target, 02 section 7.3
  variants?: ('wall' | 'knee' | 'full')[];
  formCheck?: 'push_up' | 'warrior_2' | 'curl';    // has form rules in handoff 3
  steps: [string, string, string]; cue: string;
}
