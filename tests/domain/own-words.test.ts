import { describe, expect, it } from 'vitest';
import { inOwnWords, languageOf, shownIn, withNote } from '@/domain/own-words';
import { painWords } from '@/domain/pain-words';
import { LINES } from '@/domain/script/lines';

const AT = 'tomorrow at 7:00 PM';
const CALL = [
  LINES.hello('Asha'), LINES.last.done, LINES.last.skipped, LINES.last.none, LINES.plan(AT), LINES.ok(), LINES.skip, LINES.wellDone('Asha'), LINES.felt,
  LINES.next(AT), LINES.next(''), LINES.notLogged('Asha'), LINES.skipped('Asha'), LINES.offer, LINES.nextIs(AT), LINES.noNext, LINES.bye,
];
const CHAT = [
  'I am a bit slow right now.', 'Here is what I heard. Is this right?', 'I am here for your workout. Tell me your sets, or ask me about today.',
  `There is no workout to log today. Your next one is ${AT}.`, 'I can only move it to today or tomorrow. Which time is good?', `It is ${AT} already. Which time is good?`,
  `Your next workout is ${AT}: Squat 2 sets of 10, Plank 2 sets of 20 seconds.`, 'You did knee push-ups 2 sets of 8. That counts.',
  `There is no workout tomorrow. Your next workout is Saturday 2 January at 7:00 AM: Squat 2 sets of 10.`,
];

describe('the fixed sentences in Hindi and Tamil', () => {
  it.each([...CALL, ...CHAT])('%s', (text) => {
    expect(inOwnWords(text, 'hi')).toMatch(/\p{Script=Devanagari}/u);
    expect(inOwnWords(text, 'ta')).toMatch(/\p{Script=Tamil}/u);
    expect(inOwnWords(text, 'hi')).not.toMatch(/\b(?:today|tomorrow|sets? of)\b/);
    expect(inOwnWords(text, 'en')).toBeNull();
  });
  it('has none about pain, and never half a text', () => {
    expect(inOwnWords(LINES.leftOut, 'hi')).toBeNull();
    expect(inOwnWords(LINES.stopped('Asha'), 'ta')).toBeNull();
    expect(inOwnWords('Then tap Save. Something else.', 'hi')).toBeNull();
    for (const text of [...CALL, ...CHAT]) for (const code of ['hi', 'ta'] as const) expect(painWords(inOwnWords(text, code)!)).toBeFalsy();
  });
  it('says once in the short call that the voice is English, and keeps a question last', () => {
    const line = { display: 'Hi', speech: 'Hi', lang: 'en-IN' };
    expect(withNote([line], 'en', false)).toEqual([line]);
    expect(withNote([line], 'ta', false)[1]).toMatchObject({ speech: 'I speak English here. The text is in Tamil.', lang: 'en-IN' });
    expect(withNote([line], 'hi', true)[1]).toBe(line);
  });
});

it('takes the language of the words when it is clear, else the chosen one', () => {
  expect(languageOf('What is tomorrow?', { code: 'en', mix: false })).toBe('en');
  expect(languageOf('What is tomorrow?', { code: 'hi', mix: false })).toBe('hi');
  expect(languageOf('నేడు ఏమిటి?', { code: 'en', mix: false })).toBe('te');
  expect(languageOf('aaj kya hai', { code: 'ta', mix: false })).toBe('ta');
  expect(languageOf('the squats were hard', { code: 'en', mix: false })).toBe('en');
  // Who mixes with English gets the language they write in, and English has a voice.
  const mixed = { code: 'ta', mix: true } as const;
  expect(languageOf('What is tomorrow?', mixed)).toBe('en');
  expect(languageOf('naalaikku enna workout?', mixed)).toBe('ta');
  expect(languageOf('நாளைக்கு என்ன?', mixed)).toBe('ta');
  expect(languageOf('उद्या काय आहे?', { code: 'mr', mix: true })).toBe('mr');
  expect([shownIn(mixed), shownIn({ code: 'ta', mix: false })]).toEqual(['en', 'ta']);
});
