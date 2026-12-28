import { describe, expect, it } from 'vitest';
import type { OpenLog } from '@/domain/talk';
import { checkSay } from '@/domain/talk-say';
import { dayTold, dayWanted, isYes, movesOut, saysTime, setsAlone } from '@/domain/talk-heard';
import { aboutWorkout, checkAlone, checkTalk, type RawTalk, type Said, talkFacts } from '@/domain/talk-turn';
import type { UserDoc } from '@/domain/types';
import { docOf, profileOf, workoutOn } from './build';

const NOW = '2026-12-28T12:40:00.000Z'; // Monday, 6:10 PM in India
const doc = docOf(profileOf(), { workouts: [workoutOn('sun', '2026-12-27'), workoutOn('mon', '2026-12-28'), workoutOn('tue', '2026-12-29')] });
const move = (id: string, said: string, ...amounts: (number | null)[]) => ({ move: id, said, sets: amounts.map((reps) => ({ reps, seconds: null, weight_kg: null })) });
const turn = (answer: Partial<RawTalk>, words: string, more: Partial<Said> = {}, from: UserDoc = doc) => {
  const about = aboutWorkout(from, NOW, null);
  return checkTalk({ say: 'Okay.', action: 'log', day: null, time: null, felt: null, entries: [], ...answer }, from, NOW,
    { words, history: [], log: null, painAsked: false, ...more, about, facts: talkFacts(from, NOW, about, 'Simple Indian English.') });
};
const amounts = ({ propose }: ReturnType<typeof turn>) => (propose?.kind === 'log' ? propose.entries.map(({ sets }) => sets.map((one) => one.reps ?? one.holdSeconds)) : null);
const log: OpenLog = { workoutId: 'mon', felt: null, entries: [{ exerciseId: 'squat', sets: [{ reps: 10 }, { reps: 10 }, { reps: 8 }] }, { exerciseId: 'push_up', sets: [{ reps: 6 }] }] };

describe('the set that is meant', () => {
  const squats = (words: string, ...sets: (number | null)[]) => amounts(turn({ entries: [move('squat', 'Squat', ...sets)] }, words, { log }))?.[0] ?? null;
  it.each<[string, number[], number[]]>([
    ['the second set was 9', [9], [10, 9, 8]], ['the 2nd set was 9', [9], [10, 9, 8]], ['the second one was 9', [9], [10, 9, 8]], ['the second set was 9', [10, 9, 8], [10, 9, 8]],
    ['the second set was 9', [9, 10, 8], [10, 9, 8]], ['second set of squats was 9 not 10', [9], [10, 9, 8]], ['the second set was not 10 but 9', [9], [10, 9, 8]], ['9 in the second set', [9], [10, 9, 8]],
    ['the first set was 9', [9], [9, 10, 8]], ['the third set was 9', [9], [10, 10, 9]], ['the second last was 9', [9], [10, 9, 8]], ['pehla wala saat tha', [7], [7, 10, 8]], ['आखिरी वाला सात था', [7], [10, 10, 7]], ['கடைசி ஏழு', [7], [10, 10, 7]],
    ['the last one was 7', [7], [10, 10, 7]], ['the last one was 7', [10, 7], [10, 10, 7]], ['the last one was 7', [10, 10, 7], [10, 10, 7]], ['first of all, the last one was 7', [7], [10, 10, 7]], ['the last one was twenty five', [25], [10, 10, 25]],
    ['all sets were 9', [9], [9, 9, 9]], ['squats, all sets were 9', [9, 9, 9], [9, 9, 9]], ['all of them were 9', [9], [9, 9, 9]],
    ['the first and the last one were 7', [7], [7, 10, 7]], ['the first and the last one were 7', [7, 7], [7, 10, 7]], ['the first and the last one were 7', [7, 10, 7], [7, 10, 7]],
    ['the first was 9 and the last 7', [9, 7], [9, 10, 7]], ['9 in the second and 7 in the last', [9, 7], [10, 9, 7]], ['the last two were 7', [7], [10, 7, 7]],
    ['another thing, the first squat set was 9', [9], [9, 10, 8]], ['one more thing, the second was 9', [9], [10, 9, 8]], ['one more squat in the last set, 9', [9], [10, 10, 9]],
    ['I did a fourth set of squats, 5', [5], [10, 10, 8, 5]], ['one more set of 5', [5], [10, 10, 8, 5]], ['another set, 5', [5], [10, 10, 8, 5]],
    ['one more set of squats, 6', [10, 10, 6], [10, 10, 8, 6]], ['one more set of squats, 6', [10, 10, 8, 6], [10, 10, 8, 6]], ['one more set of squats, 6', [6], [10, 10, 8, 6]], ['one more set of squats, 6', [10, 10, 8], [10, 10, 8, 6]], ['one more squat, 9', [10, 10, 9], [10, 10, 8, 9]],
    ['remove the last set of squats', [10, 10], [10, 10]], ['first squats 9, 9, 9', [9, 9, 9], [9, 9, 9]], ['squats were 12, 12, 12', [12, 12, 12], [12, 12, 12]], ['only one set, 7', [7], [7]],
  ])('%s, read as %j', (words, sets, result) => expect(squats(words, ...sets)).toEqual(result));
  it('is looked for in the part about its own move', () => {
    const both = (words: string) => amounts(turn({ entries: [move('squat', 'squats', 9), move('push_up', 'push-ups', 12)] }, words, { log }));
    expect(both('the second set of squats was 9 and push-ups 12')).toEqual([[10, 9, 8], [12]]);
    expect(both('push-ups 12, and the second squats set was 9')).toEqual([[10, 9, 8], [12]]);
  });
  it('is no second of a plank', () => {
    const planks: OpenLog = { workoutId: 'mon', felt: null, entries: [{ exerciseId: 'plank', sets: [{ holdSeconds: 20 }, { holdSeconds: 20 }, { holdSeconds: 20 }] }] };
    expect(amounts(turn({ entries: [move('plank', 'plank', 30)] }, 'it was a 30 second plank', { log: planks }))).toEqual([[20, 20, 30]]);
  });
});

describe('a talk in two parts', () => {
  const history: Said['history'] = [{ who: 'you', text: 'I did squats' }, { who: 'maaya', text: 'How many?' }];
  it('gives a card with what was said just before', () => {
    expect(amounts(turn({ entries: [move('squat', 'squats', 10, 8)] }, '10 and 8', { history }))).toEqual([[10, 8]]);
    expect(amounts(turn({ entries: [move('squat', 'squats', 10, 25)] }, '10 and 8', { history }))).toEqual([[10, null]]);
  });
  it('takes nothing from what only she said, or from before the last card', () => {
    expect(turn({ entries: [move('squat', 'squats', 10)] }, '10', { history: [{ who: 'maaya', text: 'How many squats?' }] }).propose).toBeNull();
    expect(turn({ entries: [move('squat', 'squats', 10)] }, '10', { history: [...history, { who: 'maaya', text: 'Here. [card: your sets]' }] }).propose).toBeNull();
  });
  const later = (words: string, more: Said['history']) => turn({ action: 'move', day: 'today', time: '20:00' }, words, { history: more }).propose;
  it('gives the time that she asked about, only after a yes', () => {
    expect(later('yes', [{ who: 'maaya', text: 'So 8 PM is better?' }])).toMatchObject({ kind: 'move', to: { day: 'today', time: '20:00' } });
    expect(later('hmm', [{ who: 'maaya', text: 'So 8 PM is better?' }])).toBeNull();
    expect(later('yes', [{ who: 'maaya', text: 'Shall we move it?' }])).toBeNull();
    expect(later('please move it', [{ who: 'you', text: 'I like 8 more' }, { who: 'maaya', text: 'Okay.' }])).toMatchObject({ kind: 'move' });
    expect(later('later please', [{ who: 'you', text: 'squats 8' }, { who: 'maaya', text: 'Okay.' }])).toBeNull();
  });
});

it.each(['yes', 'Yes, that is right.', 'okay thanks', 'yes save it', 'haan sahi hai', 'ஆமா சரி', 'perfect, all good'])('%s is a yes', (words) => expect(isYes(words)).toBe(true));
it.each(['Okay, when do I start?', 'What is the right form for plank?', 'Fine, skip it', 'is that right?', 'right, what is next', 'ok, and it was hard', 'no, it is right', 'yes 10', ''])('"%s" is no yes', (words) => {
  expect(isYes(words)).toBe(false);
});

it.each<[string, ReturnType<typeof dayTold>]>([
  ['yesterday 10 push-ups', 'yesterday'], ['yesterday, 10 push-ups', 'yesterday'], ['kal 10 push-ups kiye', 'yesterday'], ['நேத்து 10 push-ups', 'yesterday'], ['yesterday I did 10 push-ups and it was hard', 'yesterday'],
  ['the day before yesterday 10 push-ups', 'longer ago'], ['I missed yesterday, so I did 10 push-ups', null], ['yesterday I missed, now push-ups 10', null], ['not yesterday, push-ups 10', null],
  ['push-ups 10 just now, yesterday was hard', null], ['kal se better, 10 push-ups', null], ["after yesterday's rest, 10 push-ups", null], ['better than yesterday, push-ups 10', null], ['10 push-ups', null],
])('%s: %s', (words, day) => expect(dayTold(words)).toBe(day));

it('never changes the open card of today for a workout of yesterday', () => {
  const told = { entries: [move('push_up', 'push-ups', 10)] };
  expect(turn(told, 'yesterday 10 push-ups', { log })).toMatchObject({ say: 'Save this one first. Then tell me about yesterday.', propose: null });
  expect(turn(told, 'the day before yesterday 10 push-ups')).toMatchObject({ say: 'I can only log today and yesterday.', propose: null });
  expect(turn(told, 'I missed yesterday, so I did 10 push-ups').propose).toMatchObject({ workoutId: 'mon' });
});

describe('the time that is wanted', () => {
  const to = (words: string, time: string, day: RawTalk['day'] = 'today') => turn({ action: 'move', day, time }, words);
  it('is never on a day that is too far away', () => {
    for (const words of ['on Friday at 7', 'the day after tomorrow at 7', 'parso saat baje']) {
      expect(to(words, '07:00', 'tomorrow')).toMatchObject({ say: 'I can only move it to today or tomorrow. Which time is good?', propose: null });
    }
    expect(to('on Tuesday at 7 am', '07:00').propose).toMatchObject({ to: { day: 'tomorrow', time: '07:00' } });
    expect(to('tomorrow at 7 am', '07:00').propose).toMatchObject({ to: { day: 'tomorrow' } });
    expect(dayWanted('move Monday’s workout to 9', '2026-12-28')).toBeNull();
  });
  it.each(['move my 2 sets workout later', 'I only have 10 minutes, later please', 'not now, one of these days', 'do it later', 'at 8'])('does not come from other numbers: %s', (words) => {
    expect(to(words, '21:00')).toMatchObject({ say: 'Sure. Which time is good?', propose: null });
  });
  it.each([['at 9', '21:00'], ['half past eight', '20:30'], ['quarter to nine', '20:45'], ['8.30', '20:30'], ['in ten minutes', '18:20'], ['30 minutes earlier', '18:30'], ['push it an hour', '20:00'], ['நைட் ஒன்பது மணி', '21:00'], ['नौ बजे', '21:00']])(
    'is found in %s', (words, time) => expect(saysTime(words, time)).toBe(true));
});

describe('what the model missed', () => {
  it('is a log when sets were really said', () => {
    const none = (words: string, more: Partial<Said> = {}) => turn({ action: 'none', entries: [move('squat', 'squats', 9)] }, words, more);
    expect(amounts(none('squats 9'))).toEqual([[9]]);
    expect(amounts(none('the last one was 9', { log }))).toEqual([[10, 10, 9], [6]]);
    for (const words of ['Can I do squats 9?', 'I want to do 9 squats', 'squats']) expect(none(words).propose).toBeNull();
  });
  it('is no correction after "no problem"', () => {
    const twice = { entries: [move('push_up', 'push-ups', 10), move('push_up', 'push-ups', 8)] };
    expect(amounts(turn(twice, 'push-ups 10, no problem, then push-ups 8'))).toEqual([[10, 8]]);
    expect(amounts(turn(twice, 'push-ups 10, no, push-ups 8'))).toEqual([[8]]);
  });
});

describe('a sentence of hers', () => {
  const said = (say: string) => checkSay(say, talkFacts(doc, NOW, aboutWorkout(doc, NOW, null), ''), { words: '', history: [] });
  it.each([
    'I made the change.', 'The change is made.', 'Workout moved to tomorrow.', 'Your workout moved to tomorrow.', 'Reminder set.', 'I took care of it.', 'It has been taken care of.', 'I made a note of it.', "I've written it down.", 'I wrote that down.',
    'I have it saved.', 'Your sets are in.', 'Your workout is off for today.', "I'll give you a ring.", "I'll let you know tomorrow.", 'Expect my call.', 'Maaya saved it.', 'Maine save kar diya.', 'मैंने सेव कर दिया।', 'நான் சேமித்துவிட்டேன்.',
    'That is normal, ignore it and keep going.', 'See a doc.', 'Use a heating pad.', 'Stiffness is normal.', 'You may have a fever.',
  ])('is not said: %s', (say) => expect(said(say)).toBeNull());
  it.each(['Shall I call you before the workout?', 'You are set to go.', "Let's set up your mat.", 'That is normal. Shall we start with one easy move?', 'Tell me your sets.', 'Your workout starts at 7 PM.', 'What did you do in your workout?', 'Take care of yourself.', 'Keep your feet set.'])(
    'is said: %s', (say) => expect(said(say)).toBe(say));
});

describe('an answer that is clear without a model', () => {
  const alone = (words: string, history: Said['history'], more: Partial<Said> = {}) => {
    const about = aboutWorkout(doc, NOW, null);
    return checkAlone(doc, NOW, { words, history, log: null, painAsked: false, ...more, about, facts: talkFacts(doc, NOW, about, '') });
  };
  const maaya = (text: string) => ({ who: 'maaya' as const, text });
  const you = (text: string) => ({ who: 'you' as const, text });
  const many = [you('I did squats'), maaya('How many did you do?')];
  it.each<[string, number[]]>([
    ['10 and 8', [10, 8]], ['10, 8, 6 reps', [10, 8, 6]], ['ten', [10]], ['twenty five and twenty', [25, 20]], ['three sets of ten', [10, 10, 10]], ['10 reps, 3 sets', [10, 10, 10]], ['3x10', [10, 10, 10]], ['10 times', [10]],
    ['das aur aath', [10, 8]], ['दस और आठ', [10, 8]], ['பத்து, எட்டு', [10, 8]], ['pathu ettu', [10, 8]],
  ])('%s', (words, sets) => expect(setsAlone(words)).toEqual(sets));
  it.each(['10 push-ups', 'at 8', '2.5', 'yes', '10 with 4 kilos', '2 sets of 10 and 8 and 6', ''])('"%s" is more than numbers, or not clear', (words) => expect(setsAlone(words)).toBeNull());
  it('is about the move in her question, or else in the last words of the person', () => {
    expect(amounts(alone('10 and 8', many)!)).toEqual([[10, 8]]);
    expect(alone('10 and 8', [you('I did squats and push-ups'), maaya('Nice. How many squats?')])!.propose).toMatchObject({ entries: [{ exerciseId: 'squat' }] });
    expect(alone('30 seconds', [you('I did a plank'), maaya('How long?')])!.propose).toMatchObject({ entries: [{ exerciseId: 'plank', sets: [{ holdSeconds: 30, reps: null }] }] });
  });
  it.each<[string, Said['history']]>([
    ['no move', [you('I trained'), maaya('How many?')]], ['a time', [you('squats later please'), maaya('Which time is good?')]],
    ['a question of theirs', [you('How do I do squats?'), maaya('Feet apart. Ready?')]], ['a card', [you('I did squats'), maaya('Is this right? [card: your sets]')]], ['nothing', []],
  ])('is none after %s', (_, history) => expect(alone('8', history)).toBeNull());
  it('gives each of several moves its number, in the order of the moves, and marks them', () => {
    const each = [you('I did squats and push ups'), maaya('How many of each?')];
    expect(alone('12 and 10', each)!.propose).toMatchObject({ entries: [
      { exerciseId: 'squat', sets: [{ reps: 12, check: true }] }, { exerciseId: 'push_up', sets: [{ reps: 10, check: true }] },
    ] });
    for (const words of ['12', '12, 10 and 8', '2 sets of 10']) expect(alone(words, each)).toMatchObject({ say: 'Tell me the move and the numbers, like: squats 10, 10, 8.', propose: null });
  });
  it('asks for the numbers when only the count of the sets was told', () => {
    const how = [maaya('How many sets of squats did you do?')];
    for (const words of ['3', 'three', '3 sets', 'I did 3 sets']) {
      expect(alone(words, how)).toMatchObject({ say: 'How many did you do in each set of squats?', propose: null });
      expect(alone(words, how, { log })?.propose).toBeNull();
    }
    expect(alone('3', [you('I did squats'), maaya('How many sets?')])).toMatchObject({ say: 'How many did you do in each set of squats?' });
    expect(alone('3', [maaya('How many sets?')])).toMatchObject({ say: 'Tell me the move and the numbers, like: squats 10, 10, 8.' });
    expect(amounts(alone('10, 10 and 8', [...how, you('3'), maaya('How many did you do in each set of squats?')])!)).toEqual([[10, 10, 8]]);
    expect(amounts(alone('3 sets of 10', how)!)).toEqual([[10, 10, 10]]);
  });
  it('takes a named move out of the open card', () => {
    const out = (words: string) => alone(words, [], { log });
    expect(out('remove the squats')).toMatchObject({ say: 'I changed it. Is it right now?', propose: { entries: [{ exerciseId: 'squat', said: '', sets: [] }, { exerciseId: 'push_up', sets: [{ reps: 6 }] }] } });
    expect(out('remove the squats and the push-ups')).toMatchObject({ say: expect.stringContaining('Change by hand'), propose: null });
    for (const words of ["don't remove the squats", 'remove the last set of squats', 'remove the plank', 'did you remove the squats?']) expect(out(words)).toBeNull();
  });
  it('is no set when it is zero', () => {
    expect(alone('zero', many)).toMatchObject({ say: expect.stringContaining('Tell me the move'), propose: null });
    expect(amounts(turn({ entries: [move('squat', 'squats', 0), move('push_up', 'push-ups', 9)] }, 'squats zero, push-ups 9'))).toEqual([[9]]);
    expect(amounts(turn({ entries: [move('push_up', 'push-ups', 0)] }, 'push-ups zero', { log }))).toEqual([[10, 10, 8], []]);
  });
  it('sets the effort on the open card', () => {
    const felt = (words: string, open = log) => alone(words, [], { log: open })?.propose;
    for (const [words, one] of [['it was easy', 'easy'], ['That was hard.', 'hard'], ['very hard', 'hard'], ['it was just right', 'right'], ['bahut mushkil tha', 'hard'], ['ரொம்ப கஷ்டமா இருந்துச்சு', 'hard']] as const) {
      expect(felt(words)).toMatchObject({ kind: 'log', felt: one, entries: [{ exerciseId: 'squat', sets: [{ reps: 10 }, { reps: 10 }, { reps: 8 }] }, { exerciseId: 'push_up' }] });
    }
    for (const words of ['It was not easy', "it wasn't hard", 'was it hard?', 'the last one was hard', 'easy, then hard', 'that is right', 'it was easy, squats 12']) expect(felt(words)).toBeUndefined();
    expect(alone('it was easy', [], { log: { ...log, felt: 'easy' } })).toMatchObject({ say: 'Then tap Save.', propose: null });
    expect(alone('it was easy', [])).toBeNull();
    expect(turn({ action: 'log', felt: 'easy' }, 'It was not easy', { log }).propose).toBeNull();
  });
  it('is none while a card is open', () => {
    expect(alone('10 and 8', many, { log })).toBeNull();
    expect(alone('yes', [maaya('Shall we do it at 8 PM today?')], { log })).toBeNull();
  });
  it('is a yes to one time', () => {
    const to = (question: string) => alone('yes please', [maaya(question)])?.propose;
    expect(to('Shall we do it at 8 PM today?')).toMatchObject({ kind: 'move', to: { day: 'today', time: '20:00' } });
    expect(to('So at 8?')).toMatchObject({ to: { day: 'today', time: '20:00' } });
    expect(to('Is tomorrow at 7 in the morning better?')).toMatchObject({ to: { day: 'tomorrow', time: '07:00' } });
    for (const question of ['Shall we move it?', 'Is 8 PM or 9 PM better?', 'You start at 7 PM, right?', 'Shall I call you at 8 PM?', 'Shall we start with 2 sets?', 'You start at 8 PM.']) expect(to(question)).toBeUndefined();
  });
  it('keeps the order of the words, also in a longer sentence', () => {
    expect(amounts(turn({ entries: [move('squat', 'squats', 8, 10)] }, 'squats 10 and 8'))).toEqual([[10, 8]]);
    expect(amounts(turn({ entries: [move('squat', 'squats', 8, 10), move('push_up', 'push-ups', 5, 6)] }, 'squats 10 and 8, push-ups 6 and 5'))).toEqual([[10, 8], [6, 5]]);
  });
});

describe('which moves are taken out of the card', () => {
  const card = ['squat', 'push_up', 'plank'];
  it.each([
    ['remove the squats', ['squat']], ['okay, remove the squats', ['squat']], ['remove the squats and the plank', ['squat', 'plank']],
    ['remove the squats, keep the push-ups', ['squat']], ['I did not do the squats, only the push-ups', ['squat']],
    ['I did not do the squats but I did the push-ups', ['squat']], ['I did not do the squats, I did the push-ups', ['squat']],
    ['keep the push-ups, remove the squats', ['squat']], ['I did the push-ups but I did not do the squats', ['squat']], ['only remove the squats', ['squat']],
    ['I only did the push-ups', []], ['I did not do the squats well', []], ['remove the squats, the push-ups are right', []],
    ['remove everything except the push-ups', []], ["don't remove the squats", []],
  ])('%s', (words, out) => { expect([...movesOut(words, card)].sort()).toEqual([...out].sort()); });
});
