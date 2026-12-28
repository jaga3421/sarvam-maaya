import { amountsIn, numbersOf } from './numbers';

// Numbers that a person can have said about their body or their birthday. More forms than for a workout, because nobody
// does 162 reps. When unsure it finds more, never fewer: it only guards against numbers that the model made up.

const list = (words: string, from: number): [string, number][] =>
  words.trim().split(/\s+/).flatMap((forms, i) => forms.split('/').map((word): [string, number] => [word.normalize('NFC'), from + i]));
const ORDINALS = new Map([
  ...list('first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth', 1),
  ['thirtieth', 30] as [string, number],
]);
/** [SPEAKER] 21 to 99, which are all words of their own in Hindi. */
const HINDI = new Map([
  ...list('इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस', 21),
  ...list('इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ', 41),
  ...list('इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी', 61),
  ...list('इक्यासी बयासी तिरासी चौरासी पचासी छियासी सतासी अठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे', 81),
]);
/** [SPEAKER] The same in Latin letters, as `loose` writes them. */
const ROMAN_HINDI = new Map([
  ...list('ikis bais teis chaubis pachis chabis satais athais untis tis iktis batis taintis/tentis chauntis/chautis paintis chatis saintis adtis/artis untalis chalis', 21),
  ...list('iktalis bayalis taintalis chavalis/chauvalis paintalis chiyalis saintalis adtalis/artalis unchas pachas ikyavan bavan tirpan/trepan chauvan pachpan chapan satavan athavan unsath sath', 41),
  ...list('iksath basath tirsath/tresath chaunsath/chausath painsath/paisath chiyasath sadsath/sarsath adsath/arsath unhatar satar ikhatar bahatar tihatar chauhatar pachatar/pachhatar chihatar sathatar athatar unasi asi', 61),
  ...list('ikyasi bayasi tirasi chaurasi pachasi chiyasi satasi athasi navasi nabe ikyanve/ikanve banve tiranve chauranve panchanve/pachanve chiyanve satanve athanve ninyanve/ninanve', 81),
]);
const loose = (word: string): string => word.replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/chh/g, 'ch').replace(/(.)\1+/g, '$1').replace(/anave$/, 'anve');

/** [SPEAKER] The tens in Tamil as they stand before another number, alone or joined to it: அறுபத்தி ரெண்டு, அறுபத்திரண்டு. */
const TENS: [number, RegExp][] = ([
  [20, 'இருப', 'irub|irup'], [30, 'முப்ப', 'mup+'], [40, 'நா(?:ற்|ப்)ப', 'na+r?p+'], [50, '(?:ஐ|அ)ம்ப', 'a[iy]?mb'], [60, 'அறுப', 'ar[ue]b'],
  [70, 'எழுப', 'ezh?[ue]b|elub'], [80, 'எ(?:ண்|ம்)ப', 'e[nm]b'],
] as const).map(([tens, tamil, latin]) => [tens, new RegExp(`^(?:(?:${tamil})த்த?|(?:${latin})a(?:t+h*|d+h*)+)`)]);
TENS.push([90, /^(?:தொண்ணூ(?:த்த?|ற்ற?)|tho?nn?(?:oo|u)t+h?r?)/], [100, /^(?:நூ(?:த்த?|ற்ற?)|n(?:oo|u)t+h?r?)/]);
/** From the most to the least special: ஒம்பது begins like ஒன்னு. */
const ENDS: [number, RegExp][] = [
  [9, /ொம்ப|ொன்ப|omb|onb/], [1, /ொன்|ொண்|onn|ondr/], [2, /ரண்|ரெண்|rend|rand/], [3, /மூ|moon|mun/], [4, /நா|na+[ln]/], [5, /ஞ்சு|ைந்து|anj|aindh?/],
  [6, /ாறு|aaru|aru/], [7, /ேழு|ezh|yezh|elu/], [8, /ெட்|ett/],
];
function tamilNumber(word: string): number[] {
  // "அஞ்சாம்" is the fifth, and "அஞ்சடி" five feet.
  const base = /^(.+)(?:ாம்|டி)$/.exec(word)?.[1];
  if (base) return numbersOf(`${base}ு`).map(({ value }) => value);
  for (const [tens, stem] of TENS) {
    const start = stem.exec(word)?.[0];
    if (start === undefined) continue;
    const end = ENDS.find(([, pattern]) => pattern.test(word.slice(start.length)));
    return end ? [tens + end[0]] : [tens];
  }
  return [];
}

const valuesOf = (word: string): number[] => [
  ...numbersOf(word, true).map(({ value }) => value), ...numbersOf(loose(word), true).map(({ value }) => value),
  ...[ORDINALS.get(word), HINDI.get(word), ROMAN_HINDI.get(loose(word))].filter((value) => value !== undefined), ...tamilNumber(word),
];

const HALF = /half|point five|साढ.?े|sa+dh?e|யரை|அரை|[a-z]arai(?![a-z])/;
const THOUSANDS = /(?:two thousand|do ha[jz]a+r|दो हज.?ार|(?:இ)?ரெ?ண்டாயிர[\p{L}\p{M}]*|(?:i)?rendaayira[a-z]*)((?: [\p{L}\p{M}\p{N}]+){0,3})/gu;

export function amountsSaid(words: string): Set<number> {
  const text = words.normalize('NFC').toLowerCase();
  const amounts = amountsIn(words);
  const add = (...values: number[]) => values.forEach((value) => amounts.add(value));
  // "5.5.98" is a date and no decimal, and "05051998" one too.
  for (const { value } of numbersOf(text.replace(/(?<=\p{Nd})[.,/'-](?=\p{Nd})/gu, ' '), true)) add(value);
  for (const [, day, month, year] of text.matchAll(/(?<!\d)(\d\d)(\d\d)((?:19|20)\d\d)(?!\d)/g)) add(Number(day), Number(month), Number(year));

  const tokens = [...text.matchAll(/\d+|[\p{L}\p{M}]+/gu)].map(([word]) => ({ word, values: valuesOf(word) }));
  tokens.forEach(({ values }) => add(...values));
  const valueAt = (i: number, fits: (value: number) => boolean) => tokens[i]?.values.find(fits);
  const isDigit = (value: number) => Number.isInteger(value) && value >= 0 && value < 10;
  tokens.forEach(({ word }, i) => {
    // "Two hundred", and "one six two".
    const count = valueAt(i - 1, (value) => value >= 1 && value < 10);
    if (count !== undefined && valueAt(i, (value) => value === 100) !== undefined) {
      const next = i + (tokens[i + 1]?.word === 'and' ? 2 : 1);
      const rest = [valueAt(next, (value) => value < 100) ?? 0, valueAt(next + 1, isDigit) ?? 0];
      add(count * 100, count * 100 + rest[0]!, count * 100 + rest[0]! + rest[1]!);
    }
    const three = [i, i + 1, i + 2].map((at) => valueAt(at, isDigit));
    if (three.every((one) => one !== undefined)) add(Number(three.join('')));
    // "Sixty two point three", "one point six two".
    if (word === 'point' || word === 'dot') {
      const tens = valueAt(i - 2, (value) => value >= 20 && value < 100 && value % 10 === 0) ?? 0;
      const front = valueAt(i - 1, (value) => Number.isInteger(value) && value < 250);
      const [first, second] = [valueAt(i + 1, (value) => Number.isInteger(value) && value < 100), valueAt(i + 2, isDigit)];
      if (front !== undefined && first !== undefined) {
        const decimals = [`${first}`, ...(second === undefined ? [] : [`${first}${second}`, `${first + second}`])];
        for (const part of decimals) add(Number(`${front}.${part}`), Number(`${tens + front}.${part}`));
      }
    }
  });
  if (/(?<![a-z])a met(?:re|er)/.test(text)) add(1);
  const combine = (isFirst: (value: number) => boolean, isRest: (value: number) => boolean, sum: (one: number, two: number) => number) => {
    const known = [...amounts];
    for (const one of known.filter(isFirst)) for (const two of known.filter(isRest)) add(sum(one, two));
  };
  combine((one) => one >= 20 && one < 100 && one % 10 === 0, (two) => two >= 1 && two < 10, (one, two) => one + two);
  // "One sixty two", "a hundred and sixty two" and "1 metre 62".
  combine((one) => one === 1 || one === 2 || one === 100, (two) => two > 2 && two < 100, (one, two) => (one === 100 ? 100 : one * 100) + two);
  // Only the words right after it, or "28 December two thousand" would be 2028.
  for (const [, rest] of text.matchAll(THOUSANDS)) {
    const after = /^(?: and)?((?: [\p{L}\p{M}\p{N}]+){1,2})/u.exec(rest!)?.[1];
    add(2000, ...(after ? [...amountsSaid(after)].filter((value) => Number.isInteger(value) && value < 100).map((value) => 2000 + value) : []));
  }
  if (HALF.test(text)) for (const one of amounts) if (Number.isInteger(one) && one < 250) add(one + 0.5);
  return amounts;
}
