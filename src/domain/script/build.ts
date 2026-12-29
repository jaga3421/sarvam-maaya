import { type FirstCallFacts, LEFT_OUT, type SecondCallFacts, STOPPED } from '../facts';
import { NO_TIPS, type ReadyTips } from '../tips';
import type { Call } from '../types';
import { LINES } from './lines';
import type { Choice, PlainLine, ScriptOf, StepOf } from './types';

type Script = ScriptOf<PlainLine>;
type Step = StepOf<PlainLine>;

const HURTS: Choice = { label: 'Something hurts', effect: { kind: 'pain' }, next: null };

// For English the words on screen and the words spoken are the same.
const say = (text: string): PlainLine[] => [{ display: text, speech: text, lang: 'en-IN' }];
/** The facts write "none" when there is nothing to say. */
const known = (fact: string): string => (fact === 'none' ? '' : fact);

/**
 * A whole call that works by taps. `topic` names the form point, such as "push-up depth"; the facts only hold
 * the finished sentence. `lastLine` is a checked English sentence about the last workout, or empty. Of the ideas in `tips`, the first one of each kind is said.
 */
export function buildScript(call: Pick<Call, 'kind'>, facts: FirstCallFacts | SecondCallFacts, topic: string, lastLine = '', tips = NO_TIPS): Script {
  if (call.kind === 'post_workout') return secondCall(facts as SecondCallFacts, topic, tips);
  return firstCall(facts as FirstCallFacts, topic, lastLine, tips);
}

/** Steps that follow each other without a question. */
function inOrder(steps: (Omit<Step, 'choices' | 'next'> | null)[], then: string): Step[] {
  const real = steps.filter((step) => step !== null);
  return real.map((step, index) => ({ ...step, choices: [], next: real[index + 1]?.id ?? then }));
}

function firstCall(facts: FirstCallFacts, topic: string, lastLine: string, { food, stretches }: ReadyTips): Script {
  // A fixed mistake is good news and has no cue, so it is never something to work on.
  const form = facts.form_trend === 'fixed' ? LINES.fixed(topic) : known(facts.form_cue) && LINES.workOn(facts.form_cue);
  const last = facts.last_summary.endsWith(LEFT_OUT) ? 'left_out' : facts.last_status as keyof typeof LINES.last;
  return {
    start: 'hello',
    steps: [
      ...inOrder([
        { id: 'hello', say: say(LINES.hello(facts.user_name)) },
        { id: 'last', say: say(lastLine || LINES.last[last]) },
        form ? { id: 'form', say: say(form) } : null,
      ], 'plan'),
      {
        id: 'plan', say: say(LINES.plan(facts.today_start)),
        choices: [
          { label: 'Yes, that works', effect: { kind: 'decide', decision: { action: 'confirm' } }, next: 'ok' },
          { label: 'Later today', effect: { kind: 'pick_time' }, next: 'moved' },
          { label: 'Tomorrow', effect: { kind: 'decide', decision: { action: 'move', to: { day: 'tomorrow' } } }, next: 'moved' },
          { label: 'Not today', effect: { kind: 'decide', decision: { action: 'skip' } }, next: 'skip' },
          HURTS,
        ],
      },
      { id: 'ok', say: say(LINES.ok(food[0], stretches[0])), choices: [], next: null, hasIdeas: true },
      // The ideas were for the time before.
      { id: 'moved', say: say(LINES.ok()), choices: [], next: null },
      { id: 'skip', say: say(LINES.skip), choices: [], next: null },
    ],
  };
}

function secondCall(facts: SecondCallFacts, topic: string, { food, stretches }: ReadyTips): Script {
  const ahead = known(facts.next_start) && LINES.nextIs(facts.next_start);
  const bye: Step = { id: 'bye', say: say(LINES.bye), choices: [], next: null };
  if (facts.workout_status === STOPPED || facts.workout_status === 'none') {
    // It is not asked why. Whoever wants to say it can. With "none" there is nothing to say about the workout.
    return { start: 'hello', steps: [
      { id: 'hello', say: say(facts.workout_status === STOPPED ? LINES.stopped(facts.user_name) : LINES.howAreYou(facts.user_name)), choices: [{ label: 'I feel okay', next: 'rest' }, HURTS] },
      { id: 'rest', say: say([LINES.takeItEasy, ahead].filter(Boolean).join(' ')), choices: [], next: 'bye' },
      bye,
    ] };
  }
  if (facts.workout_status !== 'done') return notDone(facts, ahead, bye);

  const form = {
    none: '', fixed: LINES.fixed(topic), improving: LINES.improving(topic),
    new: LINES.nextTime(facts.form_point, facts.form_cue), same: LINES.nextTime(facts.form_point, facts.form_cue),
  }[facts.form_trend];
  return {
    start: 'hello',
    steps: [
      ...inOrder([
        { id: 'hello', say: say(LINES.wellDone(facts.user_name)) },
        facts.workout_summary.endsWith(LEFT_OUT) ? { id: 'left_out', say: say(LINES.leftOut) } : null,
        form ? { id: 'form', say: say(form) } : null,
      ], 'felt'),
      {
        id: 'felt', say: say(LINES.felt),
        choices: [
          { label: 'Easy', effect: { kind: 'felt', felt: 'easy' }, next: 'next' },
          { label: 'Just right', effect: { kind: 'felt', felt: 'right' }, next: 'next' },
          { label: 'Hard', effect: { kind: 'felt', felt: 'hard' }, next: 'next' },
          HURTS,
        ],
      },
      { id: 'next', say: say(LINES.next(known(facts.next_start), stretches[0], food[0])), choices: [{ label: 'Okay, bye', next: 'bye' }, HURTS], hasIdeas: true },
      bye,
    ],
  };
}

function notDone(facts: SecondCallFacts, ahead: string, bye: Step): Script {
  // A skipped workout is closed: it cannot be logged, moved or skipped again, so the coach only asks.
  const isClosed = facts.workout_status === 'skipped';
  const after = ahead ? 'ahead' : 'bye';
  const next = isClosed ? after : 'offer';
  const hello: Step = {
    id: 'hello', say: say(isClosed ? LINES.skipped(facts.user_name) : LINES.notLogged(facts.user_name)),
    choices: [
      ...(isClosed ? [] : [{ label: 'I did train', effect: { kind: 'open_log' as const }, next: null }]),
      { label: 'No time', next },
      { label: 'Too tired', next },
      HURTS,
    ],
  };
  const offer: Step = {
    id: 'offer', say: say(LINES.offer),
    choices: [
      { label: 'Yes, tomorrow', effect: { kind: 'decide', decision: { action: 'move', to: { day: 'tomorrow' } } }, next: 'moved' },
      { label: 'No, skip it', effect: { kind: 'decide', decision: { action: 'skip' } }, next: after },
    ],
  };
  const moved: Step = { id: 'moved', say: say(LINES.ok()), choices: [], next: null };
  return { start: 'hello', steps: [hello, ...(isClosed ? [] : [offer, moved]), ...(ahead ? [{ id: 'ahead', say: say(ahead), choices: [], next: 'bye' }] : []), bye] };
}
