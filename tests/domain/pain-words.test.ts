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
    'lightheaded', 'felt light headed', 'light-headed after squats', 'lightheadedness', 'hard time breathing', 'had a hard time breathing', 'hard to breathe',
    'squeezing in my chest', 'burning in my chest', 'a burning feeling in the middle of my chest', 'squeezing sensation across my chest',
    'saans phul raha', 'saans phul raha tha', 'saans phol rahi hai',
    'trouble breathing', 'difficulty in breathing', 'short of breath',
    'chestpain', 'ChestPain', 'chestpains', 'heartpain',
    'chest tightness', 'my chest feels tight', 'my chest is a bit tight', 'tightness in my chest', 'tight chest',
    'chest pressure', 'pressure in my chest', 'pressure on the chest',
    'pressure in the middle of my chest', 'tightness in my upper chest', 'tight feeling in my chest', 'chest-tightness', 'chest\u2011tightness',
    'pressure on the left side of my chest', 'heaviness in the centre of my chest', 'heavy feeling in my chest', 'a tight sensation across the chest',
    'chest feels heavy', 'my chest was very heavy', 'breathing is hard', 'breathing got really hard', 'saans phool rahi hai', 'chest-pain',
    'woke up with chest tight', 'keep getting chest tight', 'no chest pain',
    'keep your chest tight, but now my chest feels tight', 'keep your chest tight, chest pain after',
    'breathing trouble', 'breathing is difficult', 'had breathing problems', 'passed out', 'almost passed out after squats', 'blacked out', 'blackout',
    'साँस नहीं आ रही', 'सांस नहीं आ रही', 'सांस लेने में तकलीफ', 'saans nahi aa rahi',
    'மயக்கம்', 'மயக்கமா இருக்கு', 'mayakkam', 'மூச்சு விட முடியல', 'மூச்சுத்திணறல்', 'chakkar', 'चक्कर आ रहा है',
    'felt giddy', 'giddiness after squats', 'a bit woozy', 'vertigo again', 'my head is spinning', 'the room started spinning', 'head spins',
    'my vision went black', 'everything went dark', 'eyes got dark for a second',
    'kanna kattudhu', 'Kanna kattuthu', 'kannai kattudhu', 'kanna konjam kattudhu', 'kanna kattuchu', 'kannu iruttudhu', 'kan irutitu varudhu',
    'thala suthudhu', 'thalai suttrudhu', 'thalai sutral', 'thala lighta suthudhu', 'thala suthuchu', 'kiru kirunu varudhu', 'mayangi vizhundhen',
    'கண்ணை கட்டுது', 'கண்ணைக் கட்டுது', 'கண்ண கட்டுது', 'கண் இருட்டுது', 'தலை சுத்துது', 'தலை சுற்றுகிறது', 'தலைச்சுற்றல்', 'தலைசுற்றல்', 'கிறுகிறுன்னு இருக்கு', 'மயங்கி விழுந்தேன்',
    'sar ghoom raha hai', 'sir ghum raha tha', 'sar bahut ghoom raha hai', 'aankhon ke saamne andhera', 'ankhon ke aage andhera chha gaya', 'behosh ho gaya',
    'सिर घूम रहा है', 'सर घूम रहा है', 'आँखों के सामने अंधेरा', 'आंखों के आगे अँधेरा छा गया', 'बेहोश हो गया',
  ])('%s', (text) => expect(painWords(text)?.urgent).toBe(true));
});

describe('pain that is not urgent, with the area when it is said in English', () => {
  it.each<[string, string | null]>([
    ['knee is paining', 'knee'], ['Plank 30 seconds twice, knee konjam valikkudhu', 'knee'], ['My SHOULDERS hurt', 'shoulder'],
    ['came back home, my knee hurts', 'knee'], ['lower back pain', 'back'], ['wrist injuries', 'wrist'], ['injured my ankle', 'ankle'],
    ['kneepain', 'knee'], ['backpain', 'back'], ['lowerbackpain', 'back'], ['hippain', 'hip'], ['KneePain today', 'knee'], ['headpain', null],
    ['my back is sore', 'back'], ['woke up with a sore neck', 'neck'], ['knee was a bit achy after', 'knee'], ['my knee is killing me', 'knee'], ['something popped in my knee', 'knee'], ['மை நீ இஸ் சோர்', 'knee'],
    ['painful', null], ['hurting a bit', null], ['valikuthu', null], ['romba vali', null], ['dard', null], ['kamardard', null],
    ['முதுகுவலி', null], ['மூட்டுவலி', null], ['முழங்கால் வலிக்குது', null], ['வலிக்கிறது', null], ['வலி', null], ['घुटने में दर्द है', null],
  ])('%s', (text, area) => expect(painWords(text)).toEqual({ area, urgent: false }));
});

describe('an injury', () => {
  it.each([
    'I got a cramp in my calf', 'leg cramps', 'sprained my ankle', 'twisted my left knee', 'my ankle got twisted', 'pulled a muscle', 'pulled my hamstring', 'my wrist is swollen', 'my nose is bleeding', 'I was vomiting',
    'pair dukh raha hai', 'पैर दुख रहा है', 'moch aa gayi', 'मोच आ गई', 'chot lag gayi', 'चोट लगी', 'sulukku', 'சுளுக்கு',
  ])('%s', (text) => expect(painWords(text)).toMatchObject({ urgent: false }));
  it.each(['sore throat', 'twisted crunches', 'pulled my shoulder blades together', 'I had a mocha', 'choti si walk', 'बहुत दुखी', 'चोटी', 'छोटी', 'मोची'])('is not in "%s"', (text) => expect(painWords(text)).toBeNull());
});

describe('no pain', () => {
  it.each([
    '', 'chest press 10 reps', 'Good workout, painting later', 'painted the wall', 'வலிமை பயிற்சி', 'வலிமையான', 'standard push-ups',
    'valid set', 'Deepavali workout', 'தீபாவளி', 'heart rate was fine', 'keep breathing', 'breathed well', 'chakra pose',
    'I passed on squats', 'passed on the plank', 'passed outside the park', 'black outfit', 'chest up, core tight', 'keep chest up and core tight',
    'core tight chest press', 'chest press 10 reps, core tight', 'pressed 10 kg, chest and back', 'chest presses', 'low pressure day',
    'keep your chest tight', 'press with chest tight', 'Keep the chest tight and press', 'went heavy on chest', 'heavy chest press', 'chest day, heavy sets',
    'hard to do, breathed well', 'squeeze your chest at the top', 'squeezing the chest', 'light weights, head up',
    'breathing hard after squats', 'push-ups with a tight core, upper chest press', 'cat-cow', 'trip to Spain', 'new campaign', 'yoghurt after', 'साँस अंदर लो', 'सास', 'breathing exercise, no issues later',
    'spinning class first', 'spin bike 10 minutes', 'head up, eyes forward', 'black shorts, dark room', 'trained in the dark',
    'kanna, nalla irundhuchu', 'kannu nalla iruku', 'belt katti squats', 'thalai suthi neck rolls', 'thala nimirndhu', 'தலை நிமிர்ந்து', 'கண் மூடி நில்லு',
    'sar ghumao', 'sir ghumana, 10 baar', 'सिर घुमाओ', 'ghoomne gaya', 'sir said good set', 'अंधेरे में कसरत',
    'back straight, 12 reps', 'legs sore but happy', 'thighs burning, great set', 'squats killed me', 'my back is not sore', 'Push-ups 10, 8, 6 pannen, konjam hard-a irundhuchu',
  ])('%s', (text) => expect(painWords(text)).toBeNull());
});
