import { describe, expect, it } from 'vitest';
import { EXERCISES } from '@/domain/library/exercises';
import { fillPlan, leftOut, rebuildPlan } from '@/domain/plan';
import { painWords, reportPain, type PainReport } from '@/domain/safety';
import type { UserDoc } from '@/domain/types';
import { normalise } from '@/domain/upkeep';
import { ctxAt, docOf } from './build';

const plan = fillPlan(docOf(), ctxAt());
const report = (doc: UserDoc, changes: Partial<PainReport>) =>
  reportPain(doc, ctxAt(), { area: 'knee', urgent: false, source: 'call', ...changes });
const withFirst = (state: 'in_progress' | 'done'): UserDoc =>
  ({ ...plan, workouts: plan.workouts.map((workout, i) => i === 0 ? { ...workout, state } : workout) });
const idsIn = (doc: UserDoc) => doc.workouts.map((workout) => workout.items.map((item) => item.exerciseId));
const loadsKnee = (id: string) => EXERCISES.some((move) => move.id === id && move.loads.includes('knee'));

describe('reportPain', () => {
  it('takes knee moves out of every open workout, and says so', () => {
    const { doc, result } = report(plan, {});
    expect(idsIn(plan).flat().some(loadsKnee)).toBe(true);
    expect(idsIn(doc).flat().some(loadsKnee)).toBe(false);
    expect(doc.workouts.every((workout) => workout.items.length === 4)).toBe(true);
    expect(doc.profile?.injuries).toMatchObject([{ area: 'knee', since: '2026-12-26', cleared: false, source: 'call' }]);
    expect(result).toEqual({ urgent: false, text: 'Stop that exercise now. I have taken out the moves that load your knee. '
      + 'If it still hurts, see a doctor or a physiotherapist before you train it again.' });
  });
  it('adds no second injury for the same area, but does after it was cleared', () => {
    const { doc } = report(plan, {});
    expect(report(doc, {}).doc.profile?.injuries).toHaveLength(1);
    const cleared = { ...doc, profile: { ...doc.profile!, injuries: doc.profile!.injuries.map((item) => ({ ...item, cleared: true })) } };
    expect(report(cleared, {}).doc.profile?.injuries).toHaveLength(2);
  });
  it('takes the moves out of a started workout, with the one that hurt, and leaves a done one', () => {
    const started = report(withFirst('in_progress'), { exerciseId: 'plank', source: 'set' }).doc.workouts[0];
    expect(started.state).toBe('in_progress');
    expect(started.items.map((item) => item.exerciseId)).toEqual(['push_up', 'glute_bridge']);
    expect(idsIn(report(withFirst('done'), {}).doc)[0]).toEqual(idsIn(plan)[0]);
  });
  it('for "other", takes out only the named move', () => {
    const { doc, result } = report(plan, { area: 'other', exerciseId: 'squat' });
    expect(idsIn(doc)).toEqual(idsIn(plan).map((ids) => ids.filter((id) => id !== 'squat')));
    expect(result.text).not.toContain('taken out');
    expect(idsIn(report(plan, { area: 'other' }).doc)).toEqual(idsIn(plan));
  });
  it('keeps one open "other" injury for each move, and the move stays away until it is cleared', () => {
    let doc = report(plan, { area: 'other', exerciseId: 'squat' }).doc;
    doc = report(report(doc, { area: 'other', exerciseId: 'squat' }).doc, { area: 'other', exerciseId: 'plank' }).doc;
    expect(doc.profile?.injuries.map((item) => item.exerciseId)).toEqual(['squat', 'plank']);

    const has = (state: UserDoc, id: string) => idsIn(state).flat().includes(id);
    const later = normalise(report(doc, {}).doc, ctxAt('2026-12-30T02:35:00.000Z'), { retry: false });   // rebuilt, and new days added
    expect(later.workouts.length).toBeGreaterThan(plan.workouts.length);
    expect([has(later, 'squat'), has(later, 'plank')]).toEqual([false, false]);
    expect(leftOut(doc.profile!)).toContainEqual({ name: 'Squat', why: 'You told us this one hurts' });

    const profile = { ...doc.profile!, injuries: doc.profile!.injuries.map((item) => ({ ...item, cleared: true })) };
    const better = rebuildPlan({ ...doc, profile }, ctxAt(), doc.profile);
    expect(idsIn(better)).toEqual(idsIn(plan));
    expect(leftOut(profile).some((item) => item.name === 'Squat')).toBe(false);
  });
  it('keeps the move of a named area, which still blocks by area only', () => {
    const { doc } = report(plan, { area: 'knee', exerciseId: 'plank' });
    expect(doc.profile?.injuries[0].exerciseId).toBe('plank');
    expect(idsIn(doc)[0]).toContain('plank');
  });
  it('stops today when it is urgent, and today stays free', () => {
    const { doc, result } = report(plan, { area: 'other', urgent: true });
    expect(result).toEqual({ urgent: true,
      text: 'Stop now. Get medical help straight away, or ask someone near you to call for help. In India, dial 112.' });
    expect(doc.workouts[0]).toMatchObject({ state: 'skipped', reason: 'pain' });
    expect(doc.calls.filter((call) => call.workoutId === doc.workouts[0].id).every((call) => call.state === 'cancelled')).toBe(true);
    expect(doc.workouts[1].state).toBe('planned');
    expect(normalise(doc, ctxAt(), { retry: false })).toBe(doc);
    expect(report(withFirst('in_progress'), { urgent: true }).doc.workouts[0].state).toBe('skipped');
  });
});

describe('painWords', () => {
  it.each<[string, ReturnType<typeof painWords>]>([
    ['Plank 30 seconds twice, knee konjam valikkudhu', { area: 'knee', urgent: false }],
    ['My SHOULDERS hurt', { area: 'shoulder', urgent: false }],
    ['came back home, my knee hurts', { area: 'knee', urgent: false }],
    ['lower back pain', { area: 'back', urgent: false }],
    ['I had chest pain', { area: null, urgent: true }],
    ['my chest hurts', { area: null, urgent: true }],
    ['pain near my heart', { area: null, urgent: true }],
    ['nenju konjam valikkudhu', { area: null, urgent: true }],
    ['நெஞ்சில் வலிக்குது', { area: null, urgent: true }],
    ['सीने में बहुत दर्द', { area: null, urgent: true }],
    ['chest press 10 reps', null],
    ['I can\u2019t breathe', { area: null, urgent: true }],
    ['felt like fainting', { area: null, urgent: true }],
    ['முழங்கால் வலிக்குது', { area: null, urgent: false }],
    ['நெஞ்சு வலி இருக்கு', { area: null, urgent: true }],
    ['घुटने में दर्द है', { area: null, urgent: false }],
    ['सीने में दर्द', { area: null, urgent: true }],
    ['Good workout, painting later', null],
    ['வலிமை பயிற்சி', null],
    ['', null],
  ])('%s', (text, expected) => expect(painWords(text)).toEqual(expected));
});
