// Which numbers a text holds, as digits or as words. It guards what a language model writes: a number that is not in
// the text it worked from is an invented one. When unsure it finds more, never fewer. A speaker must check the words.

const list = (text: string, from: number, step = 1): [string, number][] =>
  text.trim().split(/\s+/).flatMap((words, i) => words.split('/').map((word): [string, number] => [word.normalize('NFC'), from + i * step]));

const ENGLISH = new Map([
  ...list('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen', 0),
  ...list('twenty thirty forty/fourty fifty sixty seventy eighty ninety hundred', 20, 10),
  ...list('once/single twice/double/couple/pair thrice/triple', 1), ['dozen', 12] as [string, number], ['half', 0.5] as [string, number],
]);
const TAMIL = new Map([
  ...list('ஒன்னு/ஒண்ணு/ஒன்று/ஒரு ரெண்டு/இரண்டு/ரெண்டும் மூணு/மூன்று/மூனு நாலு/நான்கு அஞ்சு/ஐந்து/அஞ்சி ஆறு ஏழு எட்டு ஒன்பது/ஒம்பது பத்து', 1),
  ...list('பதினொன்னு/பதினொண்ணு/பதினொன்று பன்னெண்டு/பன்னிரண்டு/பனிரெண்டு/பன்னிரெண்டு பதிமூணு/பதிமூன்று பதினாலு/பதினான்கு பதினஞ்சு/பதினைந்து பதினாறு பதினேழு பதினெட்டு பத்தொன்பது/பத்தொம்பது', 11),
  ...list('இருபது/இருபத்தி/இருபத்து முப்பது/முப்பத்தி/முப்பத்து நாற்பது/நாப்பது/நாப்பத்தி ஐம்பது/அம்பது/அம்பத்தி அறுபது எழுபது எண்பது/எம்பது தொண்ணூறு நூறு', 20, 10),
  ...list('இருபத்தஞ்சு/இருபத்தைந்து முப்பத்தஞ்சு/முப்பத்தைந்து நாப்பத்தஞ்சு/நாற்பத்தைந்து', 25, 10), ['அரை', 0.5] as [string, number],
]);
const HINDI = new Map([
  ...list('एक दो/दोनों तीन चार पांच/पाँच छह/छः/छे/छ सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह/पन्द्रह सोलह सत्रह अठारह उन्नीस बीस', 1),
  ...list('तीस चालीस पचास साठ सत्तर अस्सी नब्बे सौ', 30, 10), ...list('पच्चीस पैंतीस पैंतालीस', 25, 10),
  ['आधा', 0.5] as [string, number], ['डेढ़', 1.5] as [string, number], ['ढाई', 2.5] as [string, number],
]);
/** Tamil and Hindi in Latin letters. "do" and "saath" are ordinary words too, so these are only for what a person said. */
const ROMAN = new Map([
  ...list('onnu/oru/ondru rendu/randu/irandu moonu/munu/moondru naalu/nalu/naangu anju/anji/aindhu aaru/aru ezhu/elu/yezhu ettu ombodhu/ombathu/onbadhu/ombadhu/onbathu pathu/paththu/pattu/patthu', 1),
  ...list('pathinonnu/padhinonnu pannendu/pannandu/pannirendu pathimoonu/padhimoonu pathinaalu/padhinaalu pathinanju/padhinanju/pathinanji pathinaaru/padhinaaru pathinezhu/padhinezhu pathinettu/padhinettu pathombodhu/paththombodhu', 11),
  ...list('irubadhu/irubathu/irupathu/irupadhu/irubaththi muppadhu/muppathu/muppaththi naapadhu/naapathu/narpadhu/narpathu ambadhu/ambathu/aimbadhu/aimbathu arubadhu/arubathu ezhubadhu enbadhu thonnooru nooru', 20, 10),
  ...list('ek do teen/tin char/chaar paanch/panch/paach chhe/che/chhah/chah saat/sat aath/aat nau das/dus gyarah/gyaarah barah/baarah terah chaudah pandrah/pandra solah satrah atharah/athaarah unnis bees/bis', 1),
  ...list('tees/tis chalis/chaalis/chalees pachas/pachaas saath/sath sattar assi nabbe sau', 30, 10), ...list('pachees/pachis paintees paintalis', 25, 10),
  ['dedh', 1.5] as [string, number], ['dhai', 2.5] as [string, number], ['arai', 0.5] as [string, number], ['aadha', 0.5] as [string, number],
]);

const MINUTES = /minut|(?<![a-z])mins?(?![a-z])|nimish|நிமிஷ|நிமிட|மினிட்|मिनट|मिनिट/;
const SCRIPTS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];

/** Digits of Indian scripts as 0 to 9. */
const westernDigits = (text: string): string => text.replace(/\p{Nd}/gu, (digit) => {
  const code = digit.codePointAt(0)!;
  const zero = SCRIPTS.find((start) => code >= start && code < start + 10);
  return zero === undefined ? digit : String(code - zero);
});

interface Found { value: number; at: number; isWord: boolean }

/** "மூணும்" and "तीनों", all three of them, are three as well. */
const bare = (word: string): string => word.replace(/(?<=\u0bc1)(?:\u0bae\u0bcd|\u0bae\u0bc7)$|\u094b\u0902$/u, '');

/** Every number in the text, in order. `isSpoken` also reads Tamil and Hindi words in Latin letters. */
export function numbersOf(text: string, isSpoken = false): Found[] {
  const plain = westernDigits(text.normalize('NFC').toLowerCase());
  const lists = [ENGLISH, TAMIL, HINDI, ...(isSpoken ? [ROMAN] : [])];
  return [...plain.matchAll(/\d+(?:[.,]\d+)?|[\p{L}\p{M}]+/gu)].flatMap(({ 0: word, index }): Found[] => {
    if (/^\d/.test(word)) return [{ value: Number(word.replace(',', '.')), at: index, isWord: false }];
    return lists.flatMap((one) => one.get(word) ?? one.get(bare(word)) ?? []).slice(0, 1).map((value) => ({ value, at: index, isWord: true }));
  });
}

/** Every amount that somebody can have meant with this text: "thirty five", "two and a half" and "one minute" too. */
export function amountsIn(text: string): Set<number> {
  const found = numbersOf(text, true);
  const amounts = new Set(found.map(({ value }) => value));
  found.forEach(({ value, isWord }, i) => {
    const next = found[i + 1];
    if (!isWord || !next?.isWord) return;
    if (value >= 20 && value % 10 === 0 && next.value >= 1 && next.value < 10) amounts.add(value + next.value);
  });
  // "10,8,6" without spaces is three numbers and no decimal.
  for (const [run] of text.matchAll(/\d+(?:,\d+)+/g)) for (const part of run.split(',')) amounts.add(Number(part));
  const lower = text.toLowerCase();
  const add = (more: (one: number) => number) => {
    const known = [...amounts];
    for (const one of known) amounts.add(more(one));
  };
  if (amounts.has(0.5) || /point five|साढ़े|saadhe|sadhe|யரை|[a-z]arai(?![a-z])/.test(lower)) add((one) => one + 0.5);
  if (MINUTES.test(lower)) {
    const parts = [...amounts];
    amounts.add(1);
    add((one) => one * 60);
    // "1 minute 30" and "a minute thirty" are 90.
    for (const one of [1, ...parts]) for (const two of parts) if (Number.isInteger(one) && one <= 30 && two < 60) amounts.add(one * 60 + two);
  }
  return amounts;
}
