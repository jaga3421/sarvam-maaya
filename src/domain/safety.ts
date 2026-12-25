import { cancelCalls } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { EXERCISES } from './library/exercises';
import { rebuildPlan } from './plan';
import { localDate } from './time';
import type { BodyArea, Injury, UserDoc, Workout } from './types';

export const URGENT_TEXT =
  'Stop now. Get medical help straight away, or ask someone near you to call for help. In India, dial 112.';

/** Fixed words. No model writes or rewrites them. */
export function painText(area: BodyArea, urgent: boolean): string {
  if (urgent) return URGENT_TEXT;
  const removed = area === 'other' ? '' : ` I have taken out the moves that load your ${area}.`;   // "other" has no such moves
  return `Stop that exercise now.${removed} If it still hurts, see a doctor or a physiotherapist before you train it again.`;
}

export interface PainReport { area: BodyArea; urgent: boolean; exerciseId?: string; source: Injury['source'] }

/** Saves where it hurts, takes the moves that load it out of the plan, and stops today if it is urgent. */
export function reportPain(
  doc: UserDoc, ctx: Ctx, { area, urgent, exerciseId, source }: PainReport,
): { doc: UserDoc; result: { text: string; urgent: boolean } } {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const today = localDate(ctx.now, profile.timeZone);

  let next = doc;
  const isKnown = profile.injuries.some((injury) => !injury.cleared && injury.area === area
    && (area !== 'other' || injury.exerciseId === exerciseId));   // "other" is one injury for each move
  if (!isKnown) {
    const injury: Injury = { id: ctx.newId(), area, since: today, cleared: false, source, ...(exerciseId && { exerciseId }) };
    next = { ...doc, profile: { ...profile, injuries: [...profile.injuries, injury] } };
  }
  if (area !== 'other') next = rebuildPlan(next, ctx);

  // rebuildPlan leaves a started workout alone. There, and for "other", moves are taken out without a replacement.
  const loadsArea = (id: string) => EXERCISES.some((move) => move.id === id && move.loads.includes(area));
  for (const workout of next.workouts) {
    const applies = workout.state === 'in_progress' || (area === 'other' && isWaiting(workout));
    const items = workout.items.filter((item) => item.exerciseId !== exerciseId && !loadsArea(item.exerciseId));
    if (!applies || items.length === workout.items.length) continue;
    const virtualPt = workout.virtualPt && items.some((item) => item.exerciseId === 'push_up');
    next = replace(next, { ...workout, items, virtualPt });
    if (items.length === 0 && isWaiting(workout)) next = stop(next, workout.id);
  }

  if (urgent) {
    for (const workout of next.workouts) {
      if (workout.state === 'in_progress' || (isWaiting(workout) && workout.date === today)) next = stop(next, workout.id);
    }
  }
  return { doc: next, result: { text: painText(area, urgent), urgent } };
}

const isWaiting = (workout: Workout): boolean => workout.state === 'planned' || workout.state === 'confirmed';

const replace = (doc: UserDoc, workout: Workout): UserDoc =>
  ({ ...doc, workouts: doc.workouts.map((item) => item.id === workout.id ? workout : item) });

const stop = (doc: UserDoc, workoutId: string): UserDoc => ({
  ...doc,
  workouts: doc.workouts.map((item) => item.id === workoutId ? { ...item, state: 'skipped', reason: 'pain' } : item),
  calls: cancelCalls(doc.calls, workoutId),
});

const URGENT_WORDS = [
  'chest pain', 'faint', 'fainted', 'fainting', 'dizzy', 'can\'t breathe', 'cant breathe', 'cannot breathe', 'breathless',
  'nenju vali', 'நெஞ்சு வலி', 'மயக்கம்', 'மூச்சு', 'seene mein dard', 'सीने में दर्द',
];
const PAIN_WORDS = [
  'pain', 'painful', 'hurt', 'hurts', 'hurting', 'injury', 'vali', 'valikkudhu', 'valikuthu',
  'வலி', 'வலிக்குது', 'வலிக்கிறது', 'dard', 'दर्द',
];
/** Any pain word next to one of these is urgent. */
const HEART_WORDS = ['chest', 'heart', 'nenju', 'nenjil', 'nenjula', 'நெஞ்ச', 'seene', 'सीने'];
const AREA_WORDS: [BodyArea, string[]][] = [
  ['neck', ['neck']], ['shoulder', ['shoulder', 'shoulders']], ['elbow', ['elbow', 'elbows']],
  ['wrist', ['wrist', 'wrists']], ['hip', ['hip', 'hips']], ['knee', ['knee', 'knees']], ['ankle', ['ankle', 'ankles']],
  ['back', ['back']],   // last, because "back" is also an ordinary word
];

/** Whole words in Latin letters. Tamil and Hindi words may carry endings, but வலிமை means strength. */
function hasWord(text: string, words: string[]): boolean {
  return words.some((word) => {
    const end = /^[a-z' ]+$/.test(word) ? '(?![\\p{L}\\p{M}\\p{N}])' : '(?!மை)';
    return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${word}${end}`, 'u').test(text);
  });
}

/** A guess to fill in the pain question, or null. A hit never acts by itself. */
export function painWords(text: string): { area: BodyArea | null; urgent: boolean } | null {
  const plain = text.normalize('NFC').toLowerCase().replaceAll('\u2019', '\'').replace(/\s+/g, ' ');
  const hurts = hasWord(plain, PAIN_WORDS);
  const urgent = hasWord(plain, URGENT_WORDS) || (hurts && hasWord(plain, HEART_WORDS));
  if (!urgent && !hurts) return null;
  return { area: AREA_WORDS.find(([, words]) => hasWord(plain, words))?.[0] ?? null, urgent };
}
