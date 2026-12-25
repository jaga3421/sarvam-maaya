import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { EXERCISES } from './library/exercises';
import { rebuildPlan } from './plan';
import { addMinutes, localDate } from './time';
import type { BodyArea, Injury, UserDoc } from './types';

const REST_MINUTES = 24 * 60;

export const URGENT_TEXT =
  'Stop now. Get medical help straight away, or ask someone near you to call for help. In India, dial 112.';

/** Fixed words. No model writes or rewrites them. */
export function painText(area: BodyArea, urgent: boolean): string {
  if (urgent) return URGENT_TEXT;
  const removed = area === 'other' ? '' : ` I have taken out the moves that load your ${area}.`;   // "other" has no such moves
  return `Stop that exercise now.${removed} If it still hurts, see a doctor or a physiotherapist before you train it again.`;
}

export interface PainReport { area: BodyArea; urgent: boolean; exerciseId?: string; source: Injury['source'] }

/** Saves where it hurts, takes the moves that load it out of the plan, and starts a day of rest if it is urgent. */
export function reportPain(
  doc: UserDoc, ctx: Ctx, { area, urgent, exerciseId, source }: PainReport,
): { doc: UserDoc; result: { text: string; urgent: boolean } } {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const today = localDate(ctx.now, profile.timeZone);

  // A second move in the same area is remembered too, because every named move stays away until it is cleared.
  const open = profile.injuries.filter((injury) => !injury.cleared && injury.area === area);
  const isKnown = exerciseId || area === 'other'
    ? open.some((injury) => injury.exerciseId === exerciseId)
    : open.length > 0;
  const injury: Injury = { id: ctx.newId(), area, since: today, cleared: false, source, ...(exerciseId && { exerciseId }) };
  let next: UserDoc = isKnown ? doc : { ...doc, profile: { ...profile, injuries: [...profile.injuries, injury] } };
  if (urgent) next = startRest(next, ctx, today);
  next = rebuildPlan(next, ctx, profile);

  // rebuildPlan leaves a started workout alone. There, the moves are taken out without a replacement.
  const isOut = (id: string) => id === exerciseId || EXERCISES.some((move) => move.id === id && move.loads.includes(area));
  next = { ...next, workouts: next.workouts.map((workout) => {
    if (workout.state !== 'in_progress' || !workout.items.some((item) => isOut(item.exerciseId))) return workout;
    const items = workout.items.filter((item) => !isOut(item.exerciseId));
    return { ...workout, items, virtualPt: workout.virtualPt && items.some((item) => item.exerciseId === 'push_up') };
  }) };
  return { doc: next, result: { text: painText(area, urgent), urgent } };
}

/** Closes what is under way, today or in the next 24 hours, and cancels every call that waits or rings in that time. */
function startRest(doc: UserDoc, ctx: Ctx, today: string): UserDoc {
  const restUntil = addMinutes(ctx.now, REST_MINUTES);
  const closed = new Set(doc.workouts
    .filter((workout) => workout.state === 'in_progress'
      || (['planned', 'confirmed'].includes(workout.state) && (workout.date === today || workout.startAt < restUntil)))
    .map((workout) => workout.id));
  return {
    ...doc, restUntil,
    workouts: doc.workouts.map((workout) =>
      closed.has(workout.id) ? { ...workout, state: 'skipped', reason: 'pain' } : workout),
    calls: doc.calls.map((call) => (call.state === 'scheduled' || call.state === 'ringing')
      && (call.dueAt < restUntil || closed.has(call.workoutId)) ? { ...call, state: 'cancelled' } : call),
  };
}
