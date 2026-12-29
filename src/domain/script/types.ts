import type { Decision } from '../schedule';
import type { Felt } from '../types';

/** One thing the coach says. `lang` is a speech code, such as en-IN. */
export interface PlainLine { display: string; speech: string; lang: string }

export type Effect =
  | { kind: 'decide'; decision: Decision }
  | { kind: 'pick_time' }                          // opens a time field for today, then decides
  | { kind: 'felt'; felt: Felt }
  | { kind: 'pain' }                               // opens the pain questions
  | { kind: 'open_log' };
export interface Choice { label: string; effect?: Effect; next: string | null }     // null ends the call
/** Without choices the call goes on to `next`, or ends when there is none. */
export interface StepOf<Line> { id: string; say: Line[]; choices: Choice[]; next?: string | null; /** It tells ideas for food or stretches, which can still be on their way. */ hasIdeas?: true }
export interface ScriptOf<Line> { start: string; steps: StepOf<Line>[] }
