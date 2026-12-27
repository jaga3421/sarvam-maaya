import { mergeOutcome, saveFelt } from './answered';
import { currentWorkout } from './calls';
import type { Ctx } from './ctx';
import { callStyle } from './call-style';
import { DomainError } from './errors';
import { LOG_IT } from './facts';
import { LIMITS } from './limits';
import { confirmLog } from './log';
import { painWords } from './pain-words';
import { AREAS, reportPain } from './safety';
import { applyDecision, type Decision, type DecisionResult } from './schedule';
import { addMinutes, sayWhen } from './time';
import { applyNextTargets } from './targets';
import type { BodyArea, Call, CallEvent, CallOutcome, Felt, Id, LogEntry, UserDoc, Workout } from './types';

// What the voice agent may do during a call. A language model fills these values in, so nothing in them is trusted.

const isArea = (text: string): text is BodyArea => (AREAS as readonly string[]).includes(text);
const MAX_VALUE = 200;
const MAX_FEELING = 120;

/** Trimmed and in lower case. Nothing, "null" and "none" are all empty. */
export function clean(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return '';
  const text = String(value).slice(0, MAX_VALUE).trim().toLowerCase();
  return text === 'null' || text === 'none' ? '' : text;
}

export interface ToolReply { ok: boolean; say: string; start: string }
const refuse = (say: string): ToolReply => ({ ok: false, say, start: '' });
const NOT_CLEAR = 'I did not get the time. Ask for the day and the time.';

export interface UpdateInput { action?: unknown; day?: unknown; time?: unknown; in_minutes?: unknown }

/** The decision, or what the agent should say to get one. */
export function readUpdate(input: UpdateInput): { decision: Decision } | { ask: string } {
  const [action, day, given, minutes] = [clean(input.action), clean(input.day), clean(input.time), clean(input.in_minutes)];
  if (action === 'confirm' || action === 'skip') return { decision: { action } };
  if (action !== 'move') return { ask: NOT_CLEAR };
  if (minutes) {
    const inMinutes = /^\d{1,6}$/.test(minutes) ? Number(minutes) : 0;
    return inMinutes > 0 ? { decision: { action, to: { inMinutes } } } : { ask: NOT_CLEAR };
  }
  if (day !== '' && day !== 'today' && day !== 'tomorrow') return { ask: NOT_CLEAR };
  if (!given) {
    if (day === 'tomorrow') return { decision: { action, to: { day } } };
    return { ask: day === 'today' ? 'Ask what time today.' : NOT_CLEAR };
  }
  const time = given.padStart(5, '0');
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ask: NOT_CLEAR };
  return { decision: { action, to: { day: day || 'today', time } } };
}

const dayIn = (when: string): string => when.split(' at ')[0]!;

export function sayDecided(action: Decision['action'], { when, shifted, dropped }: DecisionResult): ToolReply {
  if (action === 'skip') return { ok: true, say: `Saved. No workout ${dayIn(when)}.`, start: '' };
  if (action === 'confirm') return { ok: true, say: `Saved. The workout stays ${when}.`, start: when };
  const other = shifted ? ` The one planned for ${dayIn(when)} moves to ${dayIn(shifted.when)}.`
    : dropped ? ` No other day was free for the one planned for ${dayIn(when)}, so that one is skipped.` : '';
  return { ok: true, say: `Saved. The workout is ${when}.${other}`, start: when };
}

/** What the agent should say about a refusal, or null when this is no matter for a conversation. */
export function sayRefused(error: unknown, decision: Decision): ToolReply | null {
  if (!(error instanceof DomainError)) return null;
  switch (error.code) {
    case 'TIME_PAST': {
      const { suggestion } = error.details ?? {};
      return refuse(`That time has already passed. ${typeof suggestion === 'string' ? `Suggest ${suggestion}.` : 'Ask for a new time.'}`);
    }
    case 'TIME_RANGE': {
      const isSoon = decision.action === 'move' && 'inMinutes' in decision.to && decision.to.inMinutes < LIMITS.minLeadMinutes;
      return refuse(isSoon ? `That is too soon. Offer a time at least ${LIMITS.minLeadMinutes} minutes from now.` : 'That is too far away. Offer today or tomorrow.');
    }
    case 'RESTING':
      return refuse(`This person is resting until ${String(error.details?.until)}. Offer a time after that.`);
    case 'WORKOUT_CLOSED':
      return refuse('This workout is already closed. It can be changed in the app.');
    case 'CONFLICT':
      return refuse('I could not save that. You can change it in the app.');
    default:
      return null;
  }
}

/**
 * The call a token belongs to. Everything that does not fit is NOT_FOUND, so an answer never tells which part was
 * wrong. A new answer gives the call a new token, and stepping down to the script takes it away.
 */
export function callOfToken(doc: UserDoc, ctx: Ctx, { callId, hash, orClosed }: { callId: Id; hash: string; orClosed?: boolean }): Call {
  const call = doc.calls.find((item) => item.id === callId);
  const isValid = call?.tokenHash === hash && !!call.tokenExpiresAt && call.tokenExpiresAt > ctx.now;
  const isRunning = call?.state === 'in_call';
  const hasJustClosed = !!orClosed && (call?.state === 'completed' || call?.state === 'failed')
    && !!call.endedAt && addMinutes(call.endedAt, LIMITS.callTokenMinutes) > ctx.now;
  if (!call || !isValid || !(isRunning || hasJustClosed)) throw new DomainError('NOT_FOUND');
  return call;
}

type Action = Exclude<CallEvent['action'], 'link'>;
type Worked<T> = { doc: UserDoc; response: T; outcome?: CallOutcome; left?: string };

/**
 * Runs a tool once. The same request straight after itself gets the saved reply and changes nothing. Only the latest
 * one counts: "4 PM", then "5 PM", then "4 PM" again must end at 4. A reply that is no longer true is not given again.
 */
function once<T extends object>(
  doc: UserDoc, ctx: Ctx, call: Call, action: Action, key: string, work: () => Worked<T>, isStillTrue: (event: CallEvent) => boolean = () => true,
): { doc: UserDoc; result: T } {
  const latest = call.events.findLast((event) => event.action === action);
  if (latest?.key === key && isStillTrue(latest)) return { doc, result: latest.response as T };
  const { doc: next, response, outcome, left } = work();
  const event: CallEvent = { at: ctx.now, action, key, response: response as Record<string, unknown>, ...(left && { left }) };
  return {
    doc: { ...next, calls: next.calls.map((item) => (item.id === call.id
      ? { ...item, ...(outcome && { outcome }), events: [...item.events, event] } : item)) },
    result: response,
  };
}

const stateOf = (workout: Workout | undefined): string => (workout ? `${workout.id} ${workout.startAt} ${workout.state}` : '');

export function updateByVoice(doc: UserDoc, ctx: Ctx, call: Call, decision: Decision): { doc: UserDoc; result: ToolReply } {
  return once(doc, ctx, call, 'update_workout', JSON.stringify(decision), () => {
    // Moving to another day makes a copy, so the call may be about a newer workout than the one it began with.
    const workout = currentWorkout(doc, call.workoutId);
    if (!workout) throw new DomainError('NOT_FOUND');
    const { doc: next, result } = applyDecision(doc, ctx, { workoutId: workout.id, decision });
    const word = decision.action === 'confirm' ? 'confirmed' : decision.action === 'skip' ? 'skipped'
      : dayIn(sayWhen(result.startAt, ctx.now, doc.profile!.timeZone)) === 'today' ? 'later_today' : 'tomorrow';
    return {
      doc: next, response: sayDecided(decision.action, result), left: stateOf(currentWorkout(next, call.workoutId)),
      outcome: { ...call.outcome, decision: word, source: 'tool' },
    };
  }, (event) => event.left === stateOf(currentWorkout(doc, call.workoutId))
    && !call.events.slice(call.events.indexOf(event)).some(({ action }) => action === 'report_pain'));
}

/** Other words and spellings for our places, on top of those that a note may use. */
const SPELLINGS: [RegExp, BodyArea][] = [
  [/\b(?:lumbar|spine|backbone|backs)\b/, 'back'], [/\bsh(?:o|u|ou)l?d[ea]rs?\b/, 'shoulder'], [/\bnees?\b/, 'knee'],
  [/\ban(?:kel|cle)s?\b/, 'ankle'], [/\brists?\b/, 'wrist'], [/\belbos?\b/, 'elbow'],
];

/**
 * "Lower back" and "shoulders" are places we have, and an unknown place becomes "other". Words such as "chest" and
 * "breathing" are urgent whatever the agent thought.
 */
export function readPain(input: { area?: unknown; urgent?: unknown }): { area: BodyArea; urgent: boolean } {
  const place = clean(input.area);
  const words = painWords(`${place} pain`);
  const isDenied = /^(?:no|not|nothing)\b/.test(place);
  const urgent = ['yes', 'true', '1', 'urgent'].includes(clean(input.urgent)) || words?.urgent === true || (!isDenied && /\bbreath/.test(place));
  if (isArea(place)) return { area: place, urgent };
  // The back of the leg is not the back.
  const where = place.replace(/[_-]+/g, ' ').replace(/\bback of\b/g, ' ');
  const area = isDenied ? undefined : painWords(`${where} pain`)?.area ?? SPELLINGS.find(([spelling]) => spelling.test(where))?.[1];
  return { area: area ?? 'other', urgent };
}

export function painByVoice(
  doc: UserDoc, ctx: Ctx, call: Call, pain: { area: BodyArea; urgent: boolean },
): { doc: UserDoc; result: { ok: boolean; say: string } } {
  return once(doc, ctx, call, 'report_pain', `${pain.area}:${pain.urgent}`, () => {
    const { doc: next, result } = reportPain(doc, ctx, { ...pain, source: 'call' });
    return {
      doc: next, response: { ok: true, say: result.text },
      outcome: { ...mergeOutcome(call.outcome, { pain, source: 'tool' }), source: 'tool' },
    };
  });
}

export interface SaidReply { ok: boolean; say: string }
const SAVED = 'Your sets are saved.';
const NOT_CHANGED = 'I did not get the change. You can make it in the app.';

/** The workout whose sets the coach may save. One that is logged already is changed on the screen, so for it this tool does nothing. */
export function shortWorkout(doc: UserDoc, { now }: Pick<Ctx, 'now'>, call: Call): Workout | null {
  const workout = call.kind === 'post_workout' ? doc.workouts.find(({ id }) => id === call.workoutId) : undefined;
  return workout && callStyle(doc, workout, now, call) !== 'normal' ? workout : null;
}

/** The answer that this call has already got for the same words. */
export const saidBefore = (call: Call, key: string): SaidReply | null => {
  const latest = call.events.findLast(({ action }) => action === 'save_and_advise');
  return latest?.key === key ? latest.response as unknown as SaidReply : null;
};

/**
 * Saves what was told in a call. Told again, with a correction, it takes the place of the first. A workout that is still
 * open is only done once a number was understood.
 */
export function saveByVoice(
  doc: UserDoc, ctx: Ctx, call: Call, { key, entries, felt, say }: { key: string; entries: LogEntry[]; felt: Felt | null; say: string },
): { doc: UserDoc; result: SaidReply } {
  return once<SaidReply>(doc, ctx, call, 'save_and_advise', key, () => {
    const workout = shortWorkout(doc, ctx, call);
    if (!workout) throw new DomainError('WORKOUT_CLOSED');
    const canSaveAll = callStyle(doc, workout, ctx.now, call) === 'save';
    if (canSaveAll && entries.length === 0) return { doc, response: { ok: false, say: workout.log ? NOT_CHANGED : `${LOG_IT} ${say}` } };
    const log = { entries, ...(felt && { felt }), source: 'voice' as const };
    return {
      doc: entries.length === 0 ? doc : workout.state !== 'done' ? confirmLog(doc, ctx, { workoutId: workout.id, log }).doc
        : applyNextTargets({ ...doc, workouts: doc.workouts.map((item) => (item === workout ? { ...workout, log: { ...log, confirmedAt: ctx.now } } : item)) }, workout.id),
      response: { ok: true, say: canSaveAll ? `${SAVED} ${say}` : say },
      ...(felt && { outcome: { ...call.outcome, felt, source: 'tool' as const } }),
    };
  });
}

export interface EndedInput {
  interaction_id?: unknown; pain_area?: unknown;
  /** Only from the words of the call: the agent has a tool for it. */
  urgent?: unknown;
  /** From the first call. */
  decision?: unknown; feeling?: unknown;
  /** From the second call. */
  felt?: unknown; question?: unknown;
}

const oneLine = (value: unknown): string => clean(value).replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').slice(0, MAX_FEELING);
const FELT: Record<string, Felt> = { easy: 'easy', right: 'right', 'just right': 'right', hard: 'hard' };

/** Whether nothing is missing any more that a live call of this kind tells after its end. */
export function hasTold(doc: UserDoc, call: Call): boolean {
  if (call.kind === 'post_workout' && call.outcome?.felt) return true;
  return hasEnded(call) && (call.kind !== 'post_workout' || !doc.workouts.find((item) => item.id === call.workoutId)?.log);
}
/** Whether the agent's own notes have come. */
export const hasEnded = (call: Call): boolean => call.events.some(({ action }) => action === 'call_ended');

/** What was noted after the call. It only fills gaps, and never moves a workout. */
export function endedByVoice(
  doc: UserDoc, ctx: Ctx, call: Call, input: EndedInput, source: 'hook' | 'pulled' | 'client_transcript' = 'hook',
): UserDoc {
  const word = clean(input.decision);
  const decision = (['confirmed', 'later_today', 'tomorrow', 'skipped'] as const).find((item) => item === word);
  const isSecond = call.kind === 'post_workout';
  const note = oneLine(isSecond ? input.question : input.feeling);
  const log = isSecond ? doc.workouts.find((item) => item.id === call.workoutId)?.log : undefined;
  // How a workout felt that nobody did means nothing.
  const felt = log ? FELT[clean(input.felt)] : undefined;
  const place = clean(input.pain_area);
  // "chest" is no place on the list, but it must not get lost. Other words that are not on it say too little.
  const read = readPain({ area: place, urgent: input.urgent });
  const pain = read.urgent || read.area !== 'other' || place === 'other' ? read : undefined;
  const interactionId = typeof input.interaction_id === 'string' ? input.interaction_id.trim() : '';

  return once(doc, ctx, call, 'call_ended', JSON.stringify([decision, note, pain, felt]), () => {
    const isNew = pain && (pain.urgent ? !call.outcome?.pain?.urgent
      : !call.outcome?.pain && !call.events.some((event) => event.action === 'report_pain'));
    // What the person chose in the log themselves counts more.
    const withFelt = felt && !log?.felt ? saveFelt(doc, call.workoutId, felt) : doc;
    const next = isNew ? reportPain(withFelt, ctx, { ...pain, source: 'call' }).doc : withFelt;
    const told = decision || note || pain || felt;
    const withId = !call.interactionId && interactionId && interactionId.length <= MAX_VALUE
      ? { ...next, calls: next.calls.map((item) => (item.id === call.id ? { ...item, interactionId } : item)) } : next;
    return {
      doc: withId, response: {},
      ...(told && { outcome: {
        ...mergeOutcome(call.outcome, { ...(decision && { decision }), ...(felt && { felt }), ...(note && { note }), ...(pain && { pain }), source }),
        // The page shows the advice for urgent pain that it has not heard of.
        ...(isNew && pain?.urgent && { source }),
      } }),
    };
  }).doc;
}
