import { describe, expect, it } from 'vitest';
import { EXERCISES } from '@/domain/library/exercises';
import { inOwnWords } from '@/domain/own-words';
import { givesSteps, tellHow, WHICH_MOVE } from '@/domain/talk-how';
import { profileOf } from './build';

const tell = (words: string) => tellHow(words, [], profileOf(), 'en');
const NAMES: Record<string, string[]> = {
  push_up: ['पुश-अप', 'पुशअप्स', 'पुश अप', 'புஷ்-அப்', 'புஷ் அப்', 'புஷ்அப்ஸ்'], squat: ['स्क्वाट', 'स्क्वॉट्स', 'स्क्वैट', 'ஸ்குவாட்', 'ஸ்க்வாட்ஸ்', 'ஸ்குவாட்டை'],
  glute_bridge: ['ग्लूट ब्रिज', 'ब्रिज', 'க்ளூட் பிரிட்ஜ்', 'ப்ரிட்ஜ்'], plank: ['प्लैंक', 'प्लांक', 'பிளாங்க்', 'ப்ளாங்க்', 'பிளேங்க்'],
  crunch: ['क्रंच', 'क्रंचेस', 'க்ரஞ்ச்', 'கிரன்ச்'], sit_up: ['सिट-अप', 'सिट अप', 'சிட்-அப்', 'சிட் அப்'], leg_raise: ['लेग रेज़', 'लेग रेज', 'லெக் ரைஸ்', 'லெக் ரேஸ்'],
  reverse_lunge: ['लंज', 'रिवर्स लंज', 'லஞ்ச்', 'ரிவர்ஸ் லஞ்ச்'], warrior_2: ['वॉरियर पोज़', 'वॉरियर टू', 'வாரியர்', 'வீரபத்ராசனம்'], tree_pose: ['ट्री पोज़', 'वृक्षासन', 'ட்ரீ போஸ்', 'விருக்ஷாசனம்'],
  downward_dog: ['डाउनवर्ड डॉग', 'अधोमुख श्वानासन', 'டவுன்வர்ட் டாக்'], cat_cow: ['कैट-काउ', 'कैट काउ', 'கேட்-கவ்', 'கேட் கவ்', 'கேட்-காவ்'], childs_pose: ['चाइल्ड पोज़', 'चाइल्ड्स पोज़', 'बालासन', 'சைல்ட் போஸ்', 'சைல்ட்ஸ் போஸ்'],
  curl: ['बाइसेप कर्ल', 'कर्ल', 'பைசெப் கர்ல்', 'கர்ல்'], shoulder_press: ['शोल्डर प्रेस', 'ஷோல்டர் பிரஸ்', 'ஷோல்டர் ப்ரெஸ்'], bent_over_row: ['बेंट ओवर रो', 'डंबल रो', 'பென்ட் ஓவர் ரோ'],
  goblet_squat: ['गॉब्लेट स्क्वाट', 'गोबलेट स्क्वाट', 'கோப்லெட் ஸ்குவாட்', 'காப்லெட் ஸ்க்வாட்'], floor_press: ['फ्लोर प्रेस', 'ஃப்ளோர் பிரஸ்'], leg_press: ['लेग प्रेस', 'லெக் பிரஸ்'],
  seated_row: ['सीटेड रो', 'சீட்டட் ரோ'], machine_chest_press: ['मशीन चेस्ट प्रेस', 'மெஷின் செஸ்ட் பிரஸ்'], lat_pulldown: ['लैट पुलडाउन', 'லேட் புல்டவுன்'], leg_curl: ['लेग कर्ल', 'லெக் கர்ல்'],
};

describe('how to do a move, asked in Hindi and Tamil letters', () => {
  it('knows every move that we have', () => {
    expect(Object.keys(NAMES).toSorted()).toEqual(EXERCISES.map(({ id }) => id).toSorted());
  });
  it.each(Object.entries(NAMES).flatMap(([id, names]) => names.map((name) => [name, id])))('%s is %s', (name, id) => {
    const asked = /\p{Script=Tamil}/u.test(name) ? `${name} எப்படி பண்றது?` : `${name} कैसे करते हैं?`;
    expect(tell(asked)?.say.toLowerCase()).toMatch(new RegExp(`^(?:full |knee )?${EXERCISES.find((move) => move.id === id)!.name.toLowerCase()}: `));
  });
  it.each(['How do I do crunches?', 'how to do shoulder presses', 'crunches kaise karte hain?'])('and in English: %s', (words) => {
    expect(tell(words)?.say).toMatch(/^(?:Crunch|Shoulder press): /);
  });
});

describe('a move that we do not have', () => {
  it.each(['How do I do a burpee?', 'How do I do a jump squat?', 'साइड प्लैंक कैसे करें?', 'How to do jumping jacks', 'how do I do this move?', 'बर्पी कैसे करते हैं?', 'burpee kaise karte hai?', 'பர்பி எப்படி பண்றது?', 'डेडलिफ्ट कैसे करूँ?', 'बर्पी के स्टेप्स बताओ', 'Can you explain the burpee to me step by step?', 'deadlift epdi pannanum?'])('gets a fixed answer: %s', (words) => {
    expect(tell(words)).toEqual({ say: WHICH_MOVE, isOwn: false });
  });
  it.each(['How do I log my workout?', 'How are you?', 'How do I change the time?', 'आज का वर्कआउट कैसे करना है?', 'How do you feel?', 'What is a streak?', 'लॉग कैसे करूँ?', 'How do I start?', 'workout எப்படி மாத்துறது?'])('and other questions do not: %s', (words) => {
    expect(tell(words)).toBeNull();
  });
  it('has the answer in Hindi and Tamil', () => {
    expect(inOwnWords(WHICH_MOVE, 'hi')).toMatch(/\p{Script=Devanagari}/u);
    expect(inOwnWords(WHICH_MOVE, 'ta')).toMatch(/\p{Script=Tamil}/u);
  });
  it('knows steps in an answer of the model', () => {
    expect(givesSteps('Bend your knees and keep your back straight.')).toBe(true);
    expect(givesSteps('அப்படியே முழங்கால் மடக்கி கீழ இறங்குங்க.')).toBe(true);
    expect(givesSteps('घुटने मोड़ो और पीठ सीधी रखो।')).toBe(true);
    expect(givesSteps('Tap the move on home to see its steps.')).toBe(false);
  });
});
