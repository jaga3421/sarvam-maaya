import { describe, expect, it } from 'vitest';
import { painWords } from '@/domain/pain-words';

describe('urgent', () => {
  it.each([
    'I had chest pain', 'I had chest pains', 'my chest is paining', 'my chest hurts', 'pain near my heart', 'CHEST PAIN',
    'chest press hurts my shoulder',
    'நெஞ்சு வலி இருக்கு', 'நெஞ்சுவலி', 'நெஞ்சில் வலிக்குது', 'மார்பு வலி', 'nenju vali', 'nenjuvali', 'nenju konjam valikkudhu', 'nenjula vali',
    'seene mein dard', 'सीने में दर्द', 'सीने में बहुत दर्द', 'छाती में दर्द', 'chhati me dard',
    'felt faint', 'I fainted', 'felt like fainting', 'dizzy', 'some dizziness', 'breathless',
    'can\u2019t breathe', 'cant breathe', 'cannot breathe', 'can not breathe', 'can\'t catch my breath', 'could not catch my breath',
    'trouble breathing', 'difficulty in breathing', 'short of breath',
    'மயக்கம்', 'மயக்கமா இருக்கு', 'mayakkam', 'மூச்சு விட முடியல', 'மூச்சுத்திணறல்', 'chakkar', 'चक्कर आ रहा है',
  ])('%s', (text) => expect(painWords(text)?.urgent).toBe(true));
});

describe('pain that is not urgent, with the area when it is said in English', () => {
  it.each<[string, string | null]>([
    ['knee is paining', 'knee'], ['Plank 30 seconds twice, knee konjam valikkudhu', 'knee'], ['My SHOULDERS hurt', 'shoulder'],
    ['came back home, my knee hurts', 'knee'], ['lower back pain', 'back'], ['wrist injuries', 'wrist'], ['injured my ankle', 'ankle'],
    ['painful', null], ['hurting a bit', null], ['valikuthu', null], ['romba vali', null], ['dard', null], ['kamardard', null],
    ['முதுகுவலி', null], ['மூட்டுவலி', null], ['முழங்கால் வலிக்குது', null], ['வலிக்கிறது', null], ['வலி', null], ['घुटने में दर्द है', null],
  ])('%s', (text, area) => expect(painWords(text)).toEqual({ area, urgent: false }));
});

describe('no pain', () => {
  it.each([
    '', 'chest press 10 reps', 'Good workout, painting later', 'painted the wall', 'வலிமை பயிற்சி', 'வலிமையான', 'standard push-ups',
    'valid set', 'Deepavali workout', 'தீபாவளி', 'heart rate was fine', 'keep breathing', 'breathed well', 'chakra pose',
    'back straight, 12 reps', 'Push-ups 10, 8, 6 pannen, konjam hard-a irundhuchu',
  ])('%s', (text) => expect(painWords(text)).toBeNull());
});
