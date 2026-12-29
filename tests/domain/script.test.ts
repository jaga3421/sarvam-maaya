import { describe, expect, it } from 'vitest';
import { buildFacts, type FirstCallFacts, type SecondCallFacts } from '@/domain/facts';
import { buildScript } from '@/domain/script/build';
import type { PlainLine, ScriptOf } from '@/domain/script/types';
import { NO_TIPS, type ReadyTips } from '@/domain/tips';
import type { CallKind, WorkoutState } from '@/domain/types';
import { ctxAt, docOf, workoutOn } from './build';

const FIRST: FirstCallFacts = {
  user_name: 'Asha', local_now: 'x', language_style: 'x', last_status: 'done', last_summary: 'x', today_plan: 'x',
  today_start: 'today at 7:00 PM', form_point: '3 of 10 push-ups were not deep enough', form_cue: 'Lower your chest', form_trend: 'new',
  meal_tip: 'x', stretch_tip: 'x',
};
const SECOND: SecondCallFacts = {
  user_name: 'Asha', local_now: 'x', language_style: 'x', workout_status: 'done', workout_summary: 'x', next_plan: 'x',
  next_start: 'tomorrow at 7:00 PM', form_point: FIRST.form_point, form_cue: FIRST.form_cue, form_trend: 'same',
  meal_tip: 'x', recovery_tip: 'x', call_style: 'normal', day_name: 'none', short_answer: 'none',
};
const TIPS: ReadyTips = { eats: 'Eats vegetarian.', food: ['Drink some water.', 'Not said.'], stretches: ['Roll your ankles.', 'Not said.'] };
const first = (changes: Partial<FirstCallFacts> = {}, tips = TIPS) => buildScript({ kind: 'pre_workout' }, { ...FIRST, ...changes }, 'push-up depth', '', tips);
const second = (changes: Partial<SecondCallFacts> = {}, tips = TIPS) => buildScript({ kind: 'post_workout' }, { ...SECOND, ...changes }, 'push-up depth', '', tips);
type Script = ScriptOf<PlainLine>;

/** Everything said until the end, taking the choice with the given label at each question. */
function play({ start, steps }: Script, ...labels: string[]): string[] {
  const said: string[] = [];
  let id: string | null | undefined = start;
  while (id) {
    const step = steps.find((item) => item.id === id)!;
    said.push(...step.say.map((line) => line.display));
    id = step.choices.length > 0 ? step.choices.find((choice) => choice.label === labels[0])!.next : step.next;
    if (step.choices.length > 0) labels.shift();
  }
  return said;
}
const labels = (script: Script, id: string) => script.steps.find((step) => step.id === id)?.choices.map((choice) => choice.label);

describe('first call', () => {
  it('says hello, the last workout, the form point and the plan, then saves', () => {
    expect(play(first(), 'Yes, that works')).toEqual([
      'Hi Asha, this is Maaya, your AI gym buddy.', 'Last time you finished your workout. Nice.', 'One thing to work on: Lower your chest.',
      'Your workout is today at 7:00 PM. Does that still work?', 'Done, it is saved. Drink some water. Roll your ankles. See you then!']);
    expect(play(first({ last_status: 'skipped' }), 'Not today').slice(-1)).toEqual(['Okay, no workout today. See you at the next one.']);
    expect(labels(first(), 'plan')).toEqual(['Yes, that works', 'Later today', 'Tomorrow', 'Not today', 'Something hurts']);
  });
  it('gives no idea without one, and none after a new time', () => {
    expect(play(first({}, NO_TIPS), 'Yes, that works').at(-1)).toBe('Done, it is saved. See you then!');
    expect(play(first(), 'Later today').at(-1)).toBe('Done, it is saved. See you then!');
  });
  it('leaves out what there is nothing to say about', () => {
    expect(play(first({ last_status: 'none', form_point: 'none', form_cue: 'none', form_trend: 'none' }), 'Tomorrow')).toEqual([
      'Hi Asha, this is Maaya, your AI gym buddy.', 'This is our first workout together.', 'Your workout is today at 7:00 PM. Does that still work?',
      'Done, it is saved. See you then!']);
  });
  it('tells a fixed mistake as good news, never as something to work on', () => {
    const said = play(first({ form_trend: 'fixed', form_cue: 'none', form_point: 'Push-up depth looks good now' }), 'Tomorrow').join(' ');
    expect(said).toContain('Your push-up depth looks good now.');
    expect(said).not.toContain('work on');
  });
});

describe('second call', () => {
  it('praises, brings up the form, asks how it felt, and looks ahead', () => {
    expect(play(second(), 'Hard', 'Okay, bye')).toEqual([
      'Well done, Asha. Workout finished.', '3 of 10 push-ups were not deep enough. Next time: Lower your chest.', 'How did it feel?',
      'Next one is tomorrow at 7:00 PM. Roll your ankles. Drink some water.', 'Okay. Talk to you soon!']);
    expect(labels(second(), 'felt')).toEqual(['Easy', 'Just right', 'Hard', 'Something hurts']);
  });
  it.each([
    ['improving', 'Your push-up depth is improving. Keep going.'], ['fixed', 'Your push-up depth looks good now.'],
  ])('says %s as good news', (form_trend, text) => expect(play(second({ form_trend }), 'Easy', 'Okay, bye')[1]).toBe(text));
  it('has no form line without one, and says when nothing is planned', () => {
    expect(play(second({ form_trend: 'none', next_start: 'none' }), 'Easy', 'Okay, bye')).toEqual([
      'Well done, Asha. Workout finished.', 'How did it feel?', 'No other workout is planned yet. Roll your ankles. Drink some water.', 'Okay. Talk to you soon!']);
  });
  it('asks what happened when nothing was logged', () => {
    const script = second({ workout_status: 'not_logged' });
    expect(labels(script, 'hello')).toEqual(['I did train', 'No time', 'Too tired', 'Something hurts']);
    expect(play(script, 'No time', 'Yes, tomorrow')).toEqual([
      'Hi Asha. There is no workout saved for today, and that is okay. What happened?', 'No problem. Shall we do it tomorrow?', 'Done, it is saved. See you then!']);
    expect(play(script, 'No time', 'No, skip it').slice(-2)).toEqual(['Your next workout is tomorrow at 7:00 PM.', 'Okay. Talk to you soon!']);
  });
  it('neither praises nor asks why after a workout that pain ended', () => {
    const script = second({ workout_status: 'stopped early' });
    expect(labels(script, 'hello')).toEqual(['I feel okay', 'Something hurts']);
    expect(play(script, 'I feel okay')).toEqual([
      'Hi Asha. You stopped early, and that was the right thing to do. How do you feel now?', 'Take it easy today. Your next workout is tomorrow at 7:00 PM.', 'Okay. Talk to you soon!']);
    expect(play(first({ last_status: 'stopped early' }), 'Tomorrow')[1]).toBe('Last time you stopped early, and that was the right thing to do.');
  });
  it('only asks how they are when a report closed the workout before it began', () => {
    const script = second({ workout_status: 'none' });
    expect(labels(script, 'hello')).toEqual(['I feel okay', 'Something hurts']);
    expect(play(script, 'I feel okay')).toEqual(['Hi Asha. How do you feel now?', 'Take it easy today. Your next workout is tomorrow at 7:00 PM.', 'Okay. Talk to you soon!']);
  });
  it('offers nothing that a skipped workout can no longer do', () => {
    const script = second({ workout_status: 'skipped' });
    expect(labels(script, 'hello')).toEqual(['No time', 'Too tired', 'Something hurts']);
    expect(play(script, 'Too tired')).toEqual(['Hi Asha. No workout today, and that is okay. What happened?', 'Your next workout is tomorrow at 7:00 PM.', 'Okay. Talk to you soon!']);
  });
});

it.each<[CallKind, WorkoutState]>([
  ['pre_workout', 'planned'], ['post_workout', 'done'], ['post_workout', 'skipped'], ['post_workout', 'planned'],
])('every %s script of a %s workout says real words and leads somewhere', (kind, state) => {
  const doc = docOf(undefined, { workouts: [workoutOn('w', '2026-12-26', { state })] });
  const call = { id: 'c', workoutId: 'w', kind, dueAt: '', state: 'ringing', attempt: 1, origin: 'manual', events: [] } as const;
  const { start, steps } = buildScript({ kind }, buildFacts(doc, ctxAt(), { ...call, events: [] }), '');
  const ids = steps.map((step) => step.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain(start);
  for (const step of steps) {
    for (const next of [step.next, ...step.choices.map((choice) => choice.next)]) if (next) expect(ids).toContain(next);
    for (const line of step.say) {
      expect(line.speech).toBe(line.display);
      expect(line.speech).not.toMatch(/undefined|none|\{|\.\.|: \./);
    }
  }
});
