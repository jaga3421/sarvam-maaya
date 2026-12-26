import { expect, it } from 'vitest';
import { amountsIn, numbersOf } from '@/domain/numbers';

it.each([
  ['Push-ups 10, 8, 6', [10, 8, 6]], ['10,8,6 squats', [10, 8, 6]], ['three sets of thirty five', [3, 35]], ['plank for a minute', [60]], ['one minute 20 seconds', [60, 20]],
  ['two and a half kilos', [2.5]], ['2.5 kg', [2.5]], ['twice', [2]], ['paththu, ettu, illa ezhu', [10, 8, 7]], ['padhinanju second', [15]], ['bees kiye do baar', [20, 2]],
  ['பத்து புஷ் அப் ரெண்டு செட், பதினஞ்சு ஸ்குவாட்', [10, 2, 15]], ['இருபத்தி அஞ்சு', [25]], ['இருபத்தஞ்சு', [25]], ['१० पुश अप, पच्चीस सेकंड', [10, 25]], ['௧௦', [10]], ['ढाई किलो', [2.5]],
])('finds what "%s" can mean', (text, wanted) => {
  const amounts = amountsIn(text);
  for (const one of wanted) expect(amounts, String(one)).toContain(one);
});
it('finds no number that is not there', () => {
  expect([...amountsIn('Good workout today, felt strong')]).toEqual([]);
  expect(amountsIn('10 push-ups')).not.toContain(100);
  expect(amountsIn('ten and eight')).not.toContain(18);
});
it('reads Tamil and Hindi in Latin letters only in speech, because "do" is also an English word', () => {
  expect(numbersOf('you do well')).toEqual([]);
  expect(numbersOf('do set', true)).toMatchObject([{ value: 2 }]);
});
