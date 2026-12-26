import { describe, expect, it } from 'vitest';
import { FAULT_ORDER } from '@/domain/library/faults';
import { hideNames, OWN, OWN_LANGUAGES, ownFault, ownMove, type OwnTexts, problemWith, showNames, TEXTS } from '@/domain/library/own-language';
import { EXERCISES } from '@/domain/library/exercises';
import { PLAIN } from '../../scripts/plain-english';

const all = new Set(TEXTS.flat());

it.each(OWN_LANGUAGES)('%s: every text belongs to one of ours, with the same numbers and move names, in its own script', (code) => {
  const texts = Object.entries(OWN[code].texts as Record<string, string>);
  expect(texts.length).toBeGreaterThan(0);
  expect(texts.filter(([english]) => !all.has(english))).toEqual([]);
  expect(texts.flatMap(([english, own]) => problemWith(own, PLAIN[english] ?? english, code) ?? [])).toEqual([]);
});
it('the plain sentences for the translator belong to our texts, and keep the numbers and names', () => {
  expect(Object.keys(PLAIN).filter((english) => !all.has(english))).toEqual([]);
  const facts = (text: string) => text.match(/\d+|push-ups|curls/g)?.sort() ?? [];
  for (const [english, plain] of Object.entries(PLAIN)) expect(facts(plain), english).toEqual(facts(english));
});

it('a line that a band shares with weights speaks of neither', () => {
  const withBand = EXERCISES.flatMap((move) => (move.withBand ? [...move.withBand.steps, move.withBand.cue] : []));
  expect(withBand.length).toBeGreaterThan(0);
  expect(withBand.filter((text) => /weight/i.test(PLAIN[text] ?? text))).toEqual([]);
});

describe('a move', () => {
  const [push] = EXERCISES;
  const texts = Object.fromEntries([...push!.steps, push!.cue].map((text, i) => [text, `அ${i}`]));
  const language = (more: Record<string, string>): OwnTexts => ({ isChecked: false, texts: more });
  it('has its steps and its cue', () => {
    expect(ownMove(push!, language(texts))).toEqual({ steps: ['அ0', 'அ1', 'அ2'], cue: 'அ3' });
  });
  it('stays in English as a whole when one text is missing', () => {
    const { [push!.steps[1]]: _, ...rest } = texts;
    expect(ownMove(push!, language(rest))).toBeNull();
  });
});

it('a mistake gets the numbers of the person, also when they are the ones we translated with', () => {
  const texts: OwnTexts = { isChecked: false, texts: {
    '7 of 12 push-ups were not deep enough': '12-ல் 7 push-ups ஆழமில்லை', '1 of 12 push-ups was not deep enough': '12-ல் 1 push-ups ஆழமில்லை',
    'Lower your chest until your elbows are well bent': 'கீழே',
  } };
  const point = (faulty: number, total: number) => ownFault('pushup.shallow', faulty, total, texts)?.point;
  expect([point(3, 10), point(1, 8), point(12, 12), point(12, 20), point(5, 7)]).toEqual([
    '10-ல் 3 push-ups ஆழமில்லை', '8-ல் 1 push-ups ஆழமில்லை', '12-ல் 12 push-ups ஆழமில்லை', '20-ல் 12 push-ups ஆழமில்லை', '7-ல் 5 push-ups ஆழமில்லை',
  ]);
  expect(FAULT_ORDER.map((code) => ownFault(code, 3, 10, { isChecked: false, texts: {} }))).toEqual(FAULT_ORDER.map(() => null));
});

it('hides the names of moves from the translator, and puts them back', () => {
  expect(hideNames('7 of 12 push-ups were')).toBe('7 of 12 [M1] were');
  expect(showNames('12-ல் 7 [M1]-ல்', '7 of 12 push-ups were')).toBe('12-ல் 7 push-ups-ல்');
});

it.each([
  ['', 'empty'], ['ஒன்று\nஇரண்டு', 'one line'], ['12-ல் push-ups ஆழமில்லை', 'numbers'], ['12-ல் 7 ஆழமில்லை', 'names'], ['12-ல் 7 <push-ups> ஆழமில்லை', 'mark'],
  ['12-ல் 7 push-ups deep இல்லை', 'English'], ['12 में 7 push-ups गहरे नहीं', 'script'], ['12 7 push-ups.', 'script'], ['ஆழமில்லை 12-ல் 7 push-ups', 'at the end'],
  ['12-ல் உன் 7 push-ups ஆழமில்லை', 'too close'], [`12-ல் 7 push-ups ${'ஆ'.repeat(200)}`, 'longer'],
])('refuses "%s"', (own, why) => {
  expect(problemWith(own, '7 of 12 push-ups were not deep enough', 'ta')).toContain(why);
});

// What the translator really wrote on 26 December.
it.each([
  ['ta', 'Rest on your forearms on the floor, with your elbows under your shoulders.', 'உங்கள் முன்கைகளை தரையில் வைத்து, உங்கள் முழங்கால்களை உங்கள் தோள்களுக்குக் கீழே வைக்கவும்.', 'other joints'],
  ['ml', 'Place one foot on the calf or thigh of the other leg, but never on the knee.', 'ഒരു കാൽ മറ്റേ കാൽമുട്ടിന്റെ മുകളിലോ തുടയിലോ വയ്ക്കുക, എന്നാൽ കാൽമുട്ടിൽ വയ്ക്കരുത്.', 'other joints'],
  ['hi', 'Pull the weights towards your waist.', 'वज़न को अपनी कमर की ओर खींचे।', 'too close a "you"'],
  ['hi', 'Push your hips backwards and keep your spine straight.', 'अपनी कमर को पीछे की ओर धकेलें और अपनी रीढ़ को सीधा रखें।', 'no hips'],
  ['ml', 'Place your forearms on the floor. Keep your elbows directly below your shoulders.', 'മുട്ടുകൾ തറയിൽ വെക്കുക. കൈമുട്ടുകൾ തോളുകൾക്ക് താഴെയായിരിക്കണം.', 'other joints'],
  ['hi', 'Stand near a wall for balance.', 'संतुलन के लिए दीवार के पास खड़े हो जाओ।', 'too close a "you"'],
  ['hi', 'Bend your elbows and lift the weights to your shoulders.', 'अपनी कोहनी को मोड़ो और वज़न को अपने कंधों तक उठाओ।', 'too close a "you"'],
  ['hi', 'Look at one still point.', 'एक स्थिर बिंदु को देखो।', 'too close a "you"'],
  ['hi', 'Relax your shoulders.', 'अपने कंधों को आराम दो।', 'too close a "you"'],
  ['hi', 'Lift two weights.', 'दो वज़न उठाएं।', null],
  // "Strain" in Malayalam has the letters of the knee in it.
  ['ml', 'Do not put any strain on your neck.', 'കഴുത്തിന് യാതൊരു ബുദ്ധിമുട്ടും ഉണ്ടാകരുത്.', null],
  ['hi', 'Step one foot back and lower the back knee.', 'एक पैर पीछे रखें और पीछे के घुटने को नीचे करें।', null],
  ['hi', 'Bring the weights down slowly until your upper arms touch the floor.', 'वज़न को धीरे-धीरे तब तक नीचे लाएँ जब तक आपकी ऊपरी भुजाएँ फर्श को न छू लें।', null],
  ['hi', 'Lift both arms.', 'अपनी दोनों भुजाओं को ऊपर उठाएं।', null],
  ['te', 'Bend the front knee and stretch both arms level.', 'ముందు మోకాలును వంచి రెండు చేతులను సమానంగా చాపు.', 'too close a "you"'],
] as const)('%s: "%s" as "%s": %s', (code, english, own, why) => {
  expect(problemWith(own, english, code)).toBe(why);
  // The same with letters that are put together another way.
  expect(problemWith(own.normalize('NFD'), english, code)).toBe(why);
});
it.each([['elbow', 'knee'], ['knee', 'elbow']])('%s for %s is refused in every language', (one, other) => {
  const words = { knee: { ta: 'முழங்கால்', hi: 'घुटने', te: 'మోకాలు', kn: 'ಮೊಣಕಾಲು', ml: 'കാൽമുട്ട്' }, elbow: { ta: 'முழங்கை', hi: 'कोहनी', te: 'మోచేయి', kn: 'ಮೊಣಕೈ', ml: 'കൈമുട്ട്' } };
  for (const code of OWN_LANGUAGES) {
    expect(problemWith(words[one as 'knee'][code], `Bend your ${one}`, code)).toBeNull();
    expect(problemWith(words[one as 'knee'][code], `Bend your ${other}`, code)).toBe('other joints');
  }
});
