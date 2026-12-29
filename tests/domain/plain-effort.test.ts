import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isPlainEffort } from '@/domain/plain-effort';

it.each([
  'My legs are burning.', 'Arms are sore from yesterday.', 'My thighs feel heavy after lunges.', 'I am so tired', 'My abs are on fire.', 'My muscles are stiff from the workout yesterday.', 'Is it normal to be sore after the first day?', 'Both my legs are really sore', 'மை லெக்ஸ் ஆர் பர்னிங்.', 'पैर जल रहे हैं।', 'आज बहुत थक गया।', 'கால் எரியுது, ஆனா சூப்பர்.', 'ரொம்ப டயர்டா இருக்கு.', 'pair thak gaye'.replace('pair', 'pairon'),
])('is ordinary effort: %s', (said) => expect(isPlainEffort(said)).toBe(true));

it.each([
  'My left leg is burning', 'My leg is sore', 'One of my legs is burning', 'My knees are burning', 'My knees are stiff', 'My shoulders burn in the plank.', 'My shoulders are sore', 'My chest feels heavy', 'My back is tired', 'My legs are too heavy to stand', 'My legs are burning and I feel strange',
  'My arms are heavy and numb', 'My legs are suddenly heavy', 'My legs are not okay', 'my head feels heavy', 'legs', 'okay', '',
])('goes to the model: %s', (said) => expect(isPlainEffort(said)).toBe(false));

it('is no complaint of the other lists of tests', () => {
  const texts = ['pain-words', 'odd-feelings', 'faint-notes', 'own-words'].map((name) => readFileSync(`tests/domain/${name}.test.ts`, 'utf8'));
  // What these tests call ordinary may be here, and nothing else of them.
  const found = texts.flatMap((text) => [...text.matchAll(/(["'])((?:(?!\1)[^\\\n])+)\1/g)].map(([, , said]) => said!)).filter(isPlainEffort);
  expect(found.filter((said) => !/burn|sore|stiff|fire|tired|heavy|जल|थक|டயர்டா|எரியுது/i.test(said))).toEqual([]);
  expect(found).toMatchInlineSnapshot(`
    [
      "My legs are burning.",
      "Arms are sore from yesterday.",
      "My abs are on fire.",
      "My thighs feel heavy after lunges.",
      "My muscles are stiff from the workout yesterday.",
      "Is it normal to be so tired?",
      "Is it normal to be sore after the first day?",
      "पैर जल रहे हैं।",
      "आज बहुत थक गया।",
      "கால் எரியுது, ஆனா சூப்பர்.",
      "ரொம்ப டயர்டா இருக்கு.",
      "konjam sore, aana okay",
    ]
  `);
});
