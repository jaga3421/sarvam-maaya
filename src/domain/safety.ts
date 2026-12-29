import { cancelCalls } from './calls';
import type { Ctx } from './ctx';
import { DomainError } from './errors';
import { pickMoves, rebuildPlan } from './plan';
import { closeForPain, isTakenOut, markDone, reportedAt, startRest } from './rest';
import { localDate } from './time';
import type { BodyArea, Injury, Instant, PlannedMove, UserDoc } from './types';

export const AREAS: readonly BodyArea[] = ['neck', 'shoulder', 'elbow', 'wrist', 'back', 'hip', 'knee', 'ankle', 'other'];

export const URGENT_TEXT =
  'Stop now. Get medical help straight away, or ask someone near you to call for help. In India, dial 112.';

/** Fixed words. No model writes or rewrites them. The plan is only spoken of once the report is saved. */
export function painText(area: BodyArea, urgent: boolean, isSaved = true): string {
  if (urgent) return URGENT_TEXT;
  const removed = area === 'other' || !isSaved ? '' : ` I have taken out the moves that load your ${area}.`;   // "other" has no such moves
  return `Stop that exercise now.${removed} If it still hurts, see a doctor or a physiotherapist before you train it again.`;
}

export interface PainReport { area: BodyArea; urgent: boolean; exerciseId?: string; source: Injury['source'];
  /** When it was reported, if the report arrives later. See `reportedAt`. */
  at?: Instant;
}

/** Saves where it hurts, takes the moves that load it out of the plan, and starts a day of rest if it is urgent. */
export function reportPain(
  doc: UserDoc, ctx: Ctx, { area, urgent, exerciseId, source, at }: PainReport,
): { doc: UserDoc; result: { text: string; urgent: boolean } } {
  const { profile } = doc;
  if (!profile) throw new DomainError('PROFILE_NEEDED');
  const since = localDate(reportedAt(at, ctx.now), profile.timeZone);

  // A second move in the same area is remembered too, because every named move stays away until it is cleared.
  const open = profile.injuries.filter((injury) => !injury.cleared && injury.area === area);
  const isKnown = exerciseId || area === 'other'
    ? open.some((injury) => injury.exerciseId === exerciseId)
    : open.length > 0;
  const injury: Injury = { id: ctx.newId(), area, since, cleared: false, source, ...(exerciseId && { exerciseId }) };
  let next: UserDoc = isKnown ? doc : { ...doc, profile: { ...profile, injuries: [...profile.injuries, injury] } };
  if (urgent) next = startRest(next, ctx, profile, at);
  // When nothing is left to do, `rebuildPlan` closes the open workouts. One that was logged just before is the same case.
  const after = next.profile!;
  next = markDone(next, (workout) => workout.date === since && pickMoves(after, workout.type).length === 0);
  next = rebuildPlan(next, ctx, profile);

  // rebuildPlan leaves a started workout alone. There, the moves are taken out without a replacement.
  const isOut = (item: PlannedMove) => isTakenOut(item, { area, exerciseId });
  next = { ...next, workouts: next.workouts.map((workout) => {
    if (workout.state !== 'in_progress' || !workout.items.some(isOut)) return workout;
    const items = workout.items.filter((item) => !isOut(item));
    // Nothing suitable is left and nothing was done, so the day is a rest. With a set there is something to log first.
    if (items.length === 0 && !next.sets.some((set) => set.workoutId === workout.id)) return closeForPain({ ...workout, items, virtualPt: false }, reportedAt(at, ctx.now));
    return { ...workout, items, virtualPt: workout.virtualPt && items.some((item) => item.exerciseId === 'push_up') };
  }) };
  // A call about a workout that has just been closed has no use.
  const begun = new Set(doc.workouts.filter(({ state }) => state === 'in_progress').map(({ id }) => id));
  for (const { id, state } of next.workouts) if (state === 'skipped' && begun.has(id)) next = { ...next, calls: cancelCalls(next.calls, id) };
  return { doc: next, result: { text: painText(area, urgent), urgent } };
}
