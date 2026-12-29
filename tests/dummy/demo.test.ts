import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Profile } from '@/contracts/profile';
import { Workout } from '@/contracts/workouts';
import { askForCall } from '@/domain/calls';
import { setConsent } from '@/domain/consent';
import { buildFacts } from '@/domain/facts';
import { addDays, addMinutes, localDate, toInstant } from '@/domain/time';
import { normalise } from '@/domain/upkeep';
import { voiceWords } from '@/domain/voice-ticket';
import { buildPersona } from '@/dummy/personas';
import { homeView } from '@/services/views';

const TODAY = '2026-12-26';
const at = (time: string, date = TODAY) => ({ now: toInstant(date, time, 'Asia/Kolkata'), newId: () => randomUUID() });
const TIMES = ['00:00', '00:05', '09:00', '17:59', '19:00', '21:59', '22:00', '23:30', '23:59'];

function facts(doc: ReturnType<typeof buildPersona>, ctx: ReturnType<typeof at>) {
  const ready = setConsent(doc, ctx, { kind: 'calls', granted: true });
  const { result } = askForCall(ready, ctx, { kind: 'post_workout', delaySeconds: 5 });
  return buildFacts(ready, ctx, result);
}

describe.each(TIMES)('the person after abs day, made at %s', (time) => {
  it.each([0, 1, 10, 60, 24 * 60, 9 * 24 * 60])('%s minutes later: today is abs day without numbers, and tomorrow is push day', (minutes) => {
    const made = buildPersona('after_abs_day', at(time));
    const now = { ...at(time), now: addMinutes(at(time).now, minutes) };
    const doc = normalise(made, now, { retry: true });
    expect(normalise(doc, now, { retry: true })).toBe(doc);
    if (minutes === 0) expect(doc).toBe(made);
    Profile.parse(doc.profile);
    doc.workouts.forEach((workout) => Workout.parse(workout));
    for (const workout of doc.workouts) expect(localDate(workout.startAt, 'Asia/Kolkata')).toBe(workout.date);
    expect(new Set(doc.workouts.map(({ date }) => date)).size).toBe(doc.workouts.length);
    expect([doc.consents, doc.devices, doc.calls]).toEqual([{}, [], []]);

    const today = localDate(now.now, 'Asia/Kolkata');
    const abs = doc.workouts.filter(({ date }) => date === today);
    expect(abs).toMatchObject([{ state: 'done', ownDay: 0, items: [{ exerciseId: 'crunch' }, { exerciseId: 'plank' }, { exerciseId: 'leg_raise' }] }]);
    expect(abs[0]).not.toHaveProperty('log');
    expect(abs[0]!.startAt <= now.now).toBe(true);
    expect(homeView(doc, now.now)).toMatchObject({ shortCall: { name: 'Abs day' }, next: { name: 'Push day', date: addDays(today, 1), when: 'tomorrow at 7:00 PM' } });
    const said = facts(doc, now);
    expect(said).toMatchObject({
      workout_status: 'done', call_style: 'short', day_name: 'abs day',
      short_answer: 'Take it easy tonight, and sleep at your usual time. Tomorrow is push day, starting with push-ups at 7:00 PM.',
    });
    expect(voiceWords(said, 'en').greeting).toBe('Hi Meera, this is Maaya, your AI gym buddy. How was your day, and which sets and reps did you do on abs day?');
  });
});

it('nobody else gets the short call or moves on with the calendar', () => {
  const doc = buildPersona('not_a_beginner', at('09:00'));
  expect(homeView(doc, at('09:00').now)).not.toHaveProperty('shortCall');
  expect(normalise(doc, at('09:00', '2026-12-27'), { retry: false }).workouts.map(({ date }) => date)).toEqual(expect.arrayContaining(doc.workouts.map(({ date }) => date)));
  const { profile, ownPlan, workouts } = buildPersona('after_abs_day', at('09:00'));
  const real = { ...buildPersona('fresh_start', at('09:00')), kind: 'real' as const, profile, ownPlan, workouts };
  expect(facts(real, at('09:00'))).toMatchObject({ call_style: 'normal', short_answer: 'none' });
});
