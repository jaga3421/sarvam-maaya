import type { PlainLine } from './script/types';
import type { LanguageChoice, LanguageCode } from './types';

// The fixed sentences of the chat and of the short call in Hindi and Tamil. The English sentence is the key, so the rules
// go on with English words, and a sentence that is not here is shown in English. [SPEAKER] No speaker has checked these yet.
// Words about pain are not here on purpose: they stay in English until a speaker has checked them.

/** The languages with these sentences. */
export type OwnWords = 'hi' | 'ta';
export const hasOwnWords = (code: LanguageCode): code is OwnWords => code === 'hi' || code === 'ta';

type Say = string | ((...parts: string[]) => string);
const DAYS: Record<OwnWords, Record<string, string>> = { hi: { today: 'आज', tomorrow: 'कल' }, ta: { today: 'இன்னைக்கு', tomorrow: 'நாளைக்கு' } };
const IS_WHEN = /^(?:today|tomorrow|[A-Z][a-z]+ \d+ [A-Z][a-z]+) at \d+:\d\d [AP]M$/;
/** "Tomorrow at 7:00 PM". The clock keeps AM and PM, which everybody knows from the app. */
const partIn = (code: OwnWords, part: string): string =>
  (IS_WHEN.test(part) ? part.replace(/^(?:today|tomorrow)/, (day) => DAYS[code][day]!).replace(' at ', ' ') : part);
/** "2 sets of 10" as "2 × 10", with the names of the moves in English. */
const moves = (text: string): string => text.replace(/(\d+) (?:sets?|holds?) of /g, '$1 × ').replace(/ seconds?/g, ' s').replace(/ each side/g, ' (L + R)');

const WHEN = `(${IS_WHEN.source.slice(1, -1)})`;
/** In a pattern, `(…)` is a part that the sentence takes over. */
const LIST: [english: string, hi: Say, ta: Say][] = [
  // The chat.
  ['I am a bit slow right now\\.', 'मैं अभी थोड़ी slow हूँ।', 'நான் இப்போ கொஞ்சம் slow-ஆ இருக்கேன்.'],
  ['I am not sure which move you mean\\. Tap a move on home to see its steps\\.', 'मुझे समझ नहीं आया कि तुम कौन सा move पूछ रहे हो। Home पर किसी move पर tap करो, वहाँ उसके steps हैं।', 'நீங்க எந்த move கேக்குறீங்கன்னு எனக்கு புரியல. Home-ல ஒரு move-ஐ தட்டுங்க, அதோட steps அங்க இருக்கு.'],
  ['Then tap Save\\.', 'तो Save दबाओ।', 'அப்போ Save-ஐ தட்டுங்க.'],
  ['Tell me the move and the numbers, like: squats 10, 10, 8\\.', 'मुझे exercise और numbers बताओ, जैसे: squats 10, 10, 8।', 'Exercise-ஐயும் numbers-ஐயும் சொல்லுங்க, இப்படி: squats 10, 10, 8.'],
  ['I changed it\\. Is it right now\\?', 'मैंने इसे बदल दिया। क्या अब सही है?', 'நான் மாத்திட்டேன். இப்போ சரியா?'],
  ['Then no sets are left\\. You can take them out with Change by hand\\.', 'फिर कोई set नहीं बचता। तुम Change से इन्हें हटा सकते हो।', 'அப்போ set எதுவும் இல்ல. Change மூலமா நீங்களே எடுக்கலாம்.'],
  ['Before a workout, something light such as a banana is good\\. After it, have your normal home meal\\.', 'Workout से पहले कुछ हल्का, जैसे केला, अच्छा है। बाद में घर का normal खाना खाओ।', 'Workout-க்கு முன்னாடி வாழைப்பழம் மாதிரி light-ஆ ஏதாவது நல்லது. அப்புறம் வீட்டு சாப்பாடு சாப்பிடுங்க.'],
  ['I am here for your workout\\. Tell me your sets, or ask me about today\\.', 'मैं तुम्हारे workout के लिए हूँ। अपने sets बताओ, या आज के बारे में पूछो।', 'நான் உங்க workout-க்காக இருக்கேன். உங்க sets சொல்லுங்க, இல்ல இன்னைக்கு பத்தி கேளுங்க.'],
  ['I can only log today and yesterday\\.', 'मैं सिर्फ़ आज और बीते कल का log कर सकती हूँ।', 'இன்னைக்கும் நேத்தும் மட்டும்தான் log பண்ண முடியும்.'],
  ['Save this one first\\. Then tell me about yesterday\\.', 'पहले इसे Save करो। फिर बीते कल के बारे में बताओ।', 'முதல்ல இதை Save பண்ணுங்க. அப்புறம் நேத்து பத்தி சொல்லுங்க.'],
  ['The workout of yesterday is saved already\\.', 'बीते कल का workout पहले से saved है।', 'நேத்து workout ஏற்கனவே save ஆயிடுச்சு.'],
  ['This workout is saved already\\.', 'यह workout पहले से saved है।', 'இந்த workout ஏற்கனவே save ஆயிடுச்சு.'],
  ['There is no workout of yesterday to log\\.', 'बीते कल का कोई workout log करने के लिए नहीं है।', 'நேத்து log பண்ண workout எதுவும் இல்ல.'],
  ['There is no workout to log today\\.', 'आज log करने के लिए कोई workout नहीं है।', 'இன்னைக்கு log பண்ண workout எதுவும் இல்ல.'],
  [`Your next one is ${WHEN}\\.`, (at) => `अगला workout ${at} है।`, (at) => `அடுத்தது ${at}.`],
  ['Here is what I heard for yesterday\\. Is this right\\?', 'बीते कल के लिए मैंने यह सुना। क्या यह सही है?', 'நேத்துக்கு நான் கேட்டது இது. இது சரியா?'],
  ['Here is what I heard\\. Is this right\\?', 'मैंने यह सुना। क्या यह सही है?', 'நான் கேட்டது இது. இது சரியா?'],
  ['There is no workout to move\\.', 'बदलने के लिए कोई workout नहीं है।', 'மாத்த workout எதுவும் இல்ல.'],
  ['Sure\\. Which time is good\\?', 'ज़रूर। कौन सा time ठीक है?', 'சரி. எந்த time நல்லா இருக்கும்?'],
  ['Which time is good\\?', 'कौन सा time ठीक है?', 'எந்த time நல்லா இருக்கும்?'],
  [`Sure\\. Your next workout is ${WHEN}\\. I can move it to today or tomorrow\\. Which day and time are good\\?`,
    (at) => `ज़रूर। अगला workout ${at} है। मैं इसे आज या कल पर कर सकती हूँ। कौन सा दिन और time ठीक है?`, (at) => `சரி. அடுத்த workout ${at}. அதை இன்னைக்கு இல்ல நாளைக்கு மாத்தலாம். எந்த நாள், எந்த time நல்லா இருக்கும்?`],
  ['Your workout has begun already, so it stays today\\.', 'तुम्हारा workout शुरू हो चुका है, इसलिए वह आज ही रहेगा।', 'உங்க workout ஏற்கனவே ஆரம்பிச்சிடுச்சு, அதனால இன்னைக்கே இருக்கும்.'],
  ['I can only move it to today or tomorrow\\.', 'मैं इसे सिर्फ़ आज या कल पर कर सकती हूँ।', 'அதை இன்னைக்கு இல்ல நாளைக்கு மட்டும்தான் மாத்தலாம்.'],
  ['I can move it to today or tomorrow\\. Which day is good\\?', 'मैं इसे आज या कल पर कर सकती हूँ। कौन सा दिन ठीक है?', 'அதை இன்னைக்கு இல்ல நாளைக்கு மாத்தலாம். எந்த நாள் நல்லா இருக்கும்?'],
  [`It is ${WHEN} already\\.`, (at) => `वह पहले से ${at} है।`, (at) => `அது ஏற்கனவே ${at} தான்.`],
  ['Shall I move it\\?', 'क्या मैं इसे बदल दूँ?', 'நான் மாத்தட்டுமா?'],
  [`Shall I move your next workout\\? It is ${WHEN} now\\.`, (at) => `क्या मैं अगला workout बदल दूँ? अभी वह ${at} है।`, (at) => `அடுத்த workout-ஐ மாத்தட்டுமா? இப்போ அது ${at}.`],
  ['That time is over\\.', 'वह time निकल चुका है।', 'அந்த time முடிஞ்சிடுச்சு.'],
  ['That is too soon or too far away\\.', 'वह बहुत जल्दी है या बहुत दूर है।', 'அது ரொம்ப சீக்கிரம் இல்ல ரொம்ப தூரம்.'],
  ['Good idea\\. Shall I call you\\?', 'अच्छा idea है। क्या मैं तुम्हें call करूँ?', 'நல்ல idea. நான் உங்களுக்கு call பண்ணட்டுமா?'],
  ['How many did you do in each set of (.+)\\?', (move) => `${move} के हर set में कितने किए?`, (move) => `${move}: ஒவ்வொரு set-லயும் எத்தனை பண்ணீங்க?`],
  ['Rest is fine too\\. Shall I skip it\\?', 'आराम भी ठीक है। क्या मैं इसे skip कर दूँ?', 'Rest எடுக்கிறதும் நல்லதுதான். இதை skip பண்ணட்டுமா?'],
  ['There is no workout to skip today\\.', 'आज skip करने के लिए कोई workout नहीं है।', 'இன்னைக்கு skip பண்ண workout எதுவும் இல்ல.'],
  // What comes today and next.
  [`Your next workout is ${WHEN}: ((?:[^.]|\\.\\d)+)\\.`, (at, list) => `अगला workout ${at} है: ${moves(list!)}।`, (at, list) => `அடுத்த workout ${at}: ${moves(list!)}.`],
  [`Your workout is ${WHEN}: ((?:[^.]|\\.\\d)+)\\.`, (at, list) => `तुम्हारा workout ${at} है: ${moves(list!)}।`, (at, list) => `உங்க workout ${at}: ${moves(list!)}.`],
  ['Your workout is on now: ((?:[^.]|\\.\\d)+)\\.', (list) => `तुम्हारा workout अभी चल रहा है: ${moves(list!)}।`, (list) => `உங்க workout இப்போ நடக்குது: ${moves(list!)}.`],
  ['You did ((?:[^.]|\\.\\d)+)\\. That counts\\.', (list) => `तुमने यह किया: ${moves(list!)}। यह गिना जाता है।`, (list) => `நீங்க பண்ணது: ${moves(list!)}. இது கணக்குல வரும்.`],
  ['You stopped early today, and that was the right thing to do\\. What you did counts\\.', 'आज तुम जल्दी रुक गए, और यह सही था। जो किया, वह गिना जाता है।', 'இன்னைக்கு சீக்கிரம் நிறுத்திட்டீங்க, அது சரிதான். பண்ணது கணக்குல வரும்.'],
  ['There is no workout today\\.', 'आज कोई workout नहीं है।', 'இன்னைக்கு workout இல்ல.'],
  ['There is no workout tomorrow\\.', 'कल कोई workout नहीं है।', 'நாளைக்கு workout இல்ல.'],
  // The short call.
  ['Hi (.+), this is Maaya, your AI gym buddy\\.', (name) => `Hi ${name}, मैं माया, तुम्हारी AI gym buddy।`, (name) => `Hi ${name}, நான் மாயா, உங்க AI gym buddy.`],
  ['Last time you finished your workout\\. Nice\\.', 'पिछली बार तुमने अपना workout पूरा किया। बढ़िया।', 'போன தடவை workout-ஐ முடிச்சீங்க. சூப்பர்.'],
  ['The last workout did not happen\\. That is fine, we start again\\.', 'पिछला workout नहीं हुआ। कोई बात नहीं, हम फिर शुरू करते हैं।', 'போன workout நடக்கல. பரவாயில்ல, மறுபடியும் ஆரம்பிப்போம்.'],
  ['This is our first workout together\\.', 'यह साथ में हमारा पहला workout है।', 'இது நம்ம முதல் workout.'],
  [`Your workout is ${WHEN}\\. Does that still work\\?`, (at) => `तुम्हारा workout ${at} है। क्या यह अब भी ठीक है?`, (at) => `உங்க workout ${at}. இது இப்பவும் சரியா?`],
  ['Done, it is saved\\. See you then!', 'हो गया, save हो गया। तब मिलते हैं!', 'முடிஞ்சது, save ஆயிடுச்சு. அப்போ பார்ப்போம்!'],
  ['Okay, no workout today\\. See you at the next one\\.', 'ठीक है, आज workout नहीं। अगले workout पर मिलते हैं।', 'சரி, இன்னைக்கு workout இல்ல. அடுத்த தடவை பார்ப்போம்.'],
  ['Well done, (.+)\\. Workout finished\\.', (name) => `शाबाश, ${name}। Workout पूरा हुआ।`, (name) => `சூப்பர், ${name}. Workout முடிஞ்சது.`],
  ['How did it feel\\?', 'कैसा लगा?', 'எப்படி இருந்துச்சு?'],
  [`Next one is ${WHEN}\\.`, (at) => `अगला workout ${at} है।`, (at) => `அடுத்த workout ${at}.`],
  [`Your next workout is ${WHEN}\\.`, (at) => `तुम्हारा अगला workout ${at} है।`, (at) => `உங்க அடுத்த workout ${at}.`],
  ['No other workout is planned yet\\.', 'अभी कोई और workout plan में नहीं है।', 'வேற workout எதுவும் இன்னும் plan-ல இல்ல.'],
  ['Hi (.+)\\. There is no workout saved for today, and that is okay\\. What happened\\?', (name) => `Hi ${name}। आज का कोई workout save नहीं है, और यह ठीक है। क्या हुआ?`, (name) => `Hi ${name}. இன்னைக்கு workout எதுவும் save ஆகல, பரவாயில்ல. என்ன ஆச்சு?`],
  ['Hi (.+)\\. No workout today, and that is okay\\. What happened\\?', (name) => `Hi ${name}। आज workout नहीं हुआ, और यह ठीक है। क्या हुआ?`, (name) => `Hi ${name}. இன்னைக்கு workout இல்ல, பரவாயில்ல. என்ன ஆச்சு?`],
  ['No problem\\. Shall we do it tomorrow\\?', 'कोई बात नहीं। क्या हम इसे कल करें?', 'பரவாயில்ல. நாளைக்கு பண்ணலாமா?'],
  ['Okay\\. Talk to you soon!', 'ठीक है। जल्दी बात करते हैं!', 'சரி. சீக்கிரம் பேசுவோம்!'],
  // What the person taps in it.
  ['Yes, that works', 'हाँ, ठीक है', 'ஆமா, சரி'], ['Later today', 'आज बाद में', 'இன்னைக்கு அப்புறமா'], ['Tomorrow', 'कल', 'நாளைக்கு'], ['Not today', 'आज नहीं', 'இன்னைக்கு வேண்டாம்'],
  ['Easy', 'आसान', 'சுலபம்'], ['Just right', 'बिल्कुल ठीक', 'சரியா இருந்துச்சு'], ['Hard', 'मुश्किल', 'கஷ்டம்'], ['Okay, bye', 'ठीक है, bye', 'சரி, bye'],
  ['I did train', 'मैंने workout किया', 'நான் workout பண்ணேன்'], ['No time', 'समय नहीं था', 'Time இல்ல'], ['Too tired', 'बहुत थक गए', 'ரொம்ப tired'],
  ['Yes, tomorrow', 'हाँ, कल', 'ஆமா, நாளைக்கு'], ['No, skip it', 'नहीं, skip करो', 'வேண்டாம், skip பண்ணுங்க'],
];
const WORDS = LIST.map(([english, hi, ta]) => ({ pattern: new RegExp(`^${english}$`), hi, ta }));

function findOne(text: string, code: OwnWords): string | null {
  for (const words of WORDS) {
    const found = words.pattern.exec(text);
    if (!found) continue;
    const say = words[code];
    return typeof say === 'string' ? say : say(...found.slice(1).map((part) => partIn(code, part)));
  }
  return null;
}

/** The text in this language, or null when a sentence of it is missing. So it is never half in one language and half in the other. */
export function inOwnWords(text: string, code: LanguageCode): string | null {
  if (!hasOwnWords(code)) return null;
  const whole = findOne(text, code);
  if (whole !== null) return whole;
  for (const { index } of text.matchAll(/(?<=[.?!]) /g)) {
    const first = findOne(text.slice(0, index), code);
    const rest = first === null ? null : inOwnWords(text.slice(index + 1), code);
    if (rest !== null) return `${first} ${rest}`;
  }
  return null;
}

/** [SPEAKER] Said once in the short call: the voice is English, and the text is not. */
const NOTE: Record<OwnWords, PlainLine> = {
  hi: { display: 'यहाँ मैं English में बोलती हूँ। Text हिंदी में है।', speech: 'I speak English here. The text is in Hindi.', lang: 'en-IN' },
  ta: { display: 'இங்க நான் English-ல பேசுறேன். Text தமிழ்ல இருக்கு.', speech: 'I speak English here. The text is in Tamil.', lang: 'en-IN' },
};
/** The first lines of the short call. A question stays last. */
export function withNote(lines: PlainLine[], code: LanguageCode, isQuestion: boolean): PlainLine[] {
  if (!hasOwnWords(code)) return lines;
  return isQuestion ? [NOTE[code], ...lines] : [...lines, NOTE[code]];
}

const SCRIPTS: [LanguageCode, RegExp][] = [
  ['hi', /\p{Script=Devanagari}/u], ['ta', /\p{Script=Tamil}/u], ['te', /\p{Script=Telugu}/u], ['kn', /\p{Script=Kannada}/u], ['ml', /\p{Script=Malayalam}/u],
  ['bn', /\p{Script=Bengali}/u], ['gu', /\p{Script=Gujarati}/u], ['pa', /\p{Script=Gurmukhi}/u], ['or', /\p{Script=Oriya}/u],
];
/** [SPEAKER] Words of Hindi and Tamil in Latin letters that are no English words. */
const LATIN: [LanguageCode, RegExp][] = [
  ['hi', /(?<![a-z])(?:kya|hai|hain|hoon|karna|karoon|karun|mera|meri|mujhe|kaise|aaj|kitne|kitna|nahin|nahi|batao|mushkil|tha|thi|kiya|kiye)(?![a-z])/],
  ['ta', /(?<![a-z])(?:enna|naalaikku|naalaiku|innaikku|inniku|innaiku|epdi|eppadi|epadi|pannanum|pannen|iruku|irukku|romba|evlo|evvalavu|sollu|sollunga|venum|vendam)(?![a-z])/],
];
/** Languages that share a script with the one in the list above. */
const SAME_SCRIPT: Partial<Record<LanguageCode, LanguageCode>> = { mr: 'hi', as: 'bn' };

/**
 * The language to answer in: the one of the words when that is clear, else the chosen one. Somebody who mixes it with
 * English gets English for English words: only English has a voice.
 */
export function languageOf(words: string, { code, mix }: LanguageChoice): LanguageCode {
  const text = words.normalize('NFC').toLowerCase();
  const chosen = mix ? 'en' : code;
  const used = SCRIPTS.find(([, script]) => script.test(text))?.[0] ?? (chosen === 'en' ? LATIN.find(([, list]) => list.test(text))?.[0] : undefined);
  if (!used) return chosen;
  return SAME_SCRIPT[code] === used ? code : used;
}
/** Whether a sentence has words in the letters of this language. English is always fine. */
export function isIn(say: string, code: LanguageCode): boolean {
  const own = SCRIPTS.find(([one]) => one === (SAME_SCRIPT[code] ?? code))?.[1];
  return !own || own.test(say);
}
/** The language that the short call is shown in. Its voice is English, so somebody who mixes reads English too. */
export const shownIn = ({ code, mix }: LanguageChoice): LanguageCode => (mix ? 'en' : code);
