import { loose, namesInEnglish } from './library/own-letters';
import { painIn } from './pain-denied';
import { painWords } from './pain-words';

// "Is my squat form perfect now?" and "How many squats did you see?" are no complaints. When the model that senses pain
// gave no answer, they led to "Did something hurt?" all the same. A missed pain is far worse than one question too many, so
// this knows few words, and any other word makes it false. No word for a part of the body, for a feeling, or such as "wrong",
// "stop", "still", "why" and "can" may ever come in here. [SPEAKER] for the Hindi and Tamil.

// `namesInEnglish` takes this Tamil ending away.
const list = (words: string): string[] => words.trim().split(/\s+/).map((word) => loose(word).replace(/ும்$/u, ''));

/** What the question is about. One of these must be in it. "Sit up" alone can be about getting up from the floor. */
const ABOUT = new Set(list(`
  squat squats lunge lunges plank planks crunch crunches curl curls pushup pushups situps burpees
  form technique posture plan workout workouts set sets rep reps streak
  फॉर्म फार्म प्लान वर्कआउट सेट सेट्स रेप रेप्स ஃபார்ம் ஃபோர்ம் பிளான் வொர்க்அவுட் வொர்க்கவுட் ஒர்க்அவுட் செட் செட்ஸ் ரெப்ஸ்`));
const ASKS = new Set(list(`
  how what which when is are was were did do does should
  kya kaisa kaisi kaise kitne kitni kitna kab eppadi epdi enna ethana ethanai evlo eppo sariya
  क्या कैसा कैसी कैसे कितने कितनी कितना कब எப்படி எப்டி என்ன எத்தனை எவ்வளவு எப்போ எப்போது சரியா`));
const SMALL = new Set(list(`
  many much long i you my the a an of for in to today tomorrow now next this week see count have get better good perfect correct right deep enough fix improve hold seconds
  mera meri mere hai hain tha the aaj kal agla ab sahi accha karna karne karu en ennoda irukku innaikku naalaikku adutha nalla pannanum
  मेरा मेरी मेरे है हैं था थे आज कल का की के अगला अब सही अच्छा करना करने परफेक्ट என் என்னோட இருக்கு இருக்கா இன்னைக்கு இன்னிக்கு நாளைக்கு அடுத்த இப்போ நல்லா பண்ணணும் பண்ணனும்`));
const MOST_WORDS = 12;

/** Whether these words are clearly only a question about form, numbers or the plan. */
export function isPlainQuestion(words: string): boolean {
  if (painWords(words) || painIn(words) !== 'none') return false;
  const said = (namesInEnglish(words.toLowerCase()).replace(/(?<![a-z])push[ -]ups?(?![a-z])/g, 'pushups').replace(/(?<![a-z])sit[ -]ups(?![a-z])/g, 'situps')
    .match(/[\p{L}\p{M}\p{N}'’]+/gu)) ?? [];
  return said.length <= MOST_WORDS && said.some((word) => ABOUT.has(word)) && said.some((word) => ASKS.has(word))
    && said.every((word) => ABOUT.has(word) || ASKS.has(word) || SMALL.has(word));
}
