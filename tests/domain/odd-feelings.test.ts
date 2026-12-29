import { expect, it } from 'vitest';
import { painWords } from '@/domain/pain-words';
import { isPlainQuestion } from '@/domain/plain-question';

// The model that senses pain missed these on 29 December.
const MISSED = [
  "Is it normal that my knee clicks when I squat?",
  "Should my shoulder feel like this after push-ups?",
  "Is my squat why my knee is stiff?",
  "How do I squat, my knee feels weird?",
  "Is it fine that my neck is stiff in planks?",
  "क्या स्क्वाट से घुटना सूज जाता है?",
  "ஸ்குவாட் பண்ணா முட்டி ஒரு மாதிரி இருக்கு, சரியா?",
  "என் முட்டி.",
  "ஐயோ."
];
const ODD = [
  "My wrist makes a funny noise in push-ups.",
  "Is it normal that my neck feels tight after crunches?",
  "My lower back feels off since yesterday.",
  "Something is not right with my shoulder.",
  "Should I worry that my ankle is puffy?",
  "My hip keeps clicking when I do leg raises, is that okay?",
  "I have a strange feeling in my elbow.",
  "My knee wobbles and does not feel stable.",
  "क्या घुटने से आवाज़ आना नॉर्मल है?",
  "प्लैंक के बाद गर्दन अजीब लग रही है।",
  "मेरी कमर कुछ ठीक नहीं लग रही।",
  "मेरा शोल्डर स्टिफ है।",
  "kamar ajeeb lag rahi hai",
  "என் கழுத்து ஒரு மாதிரி இருக்கு.",
  "ஸ்குவாட் பண்ணும்போது முட்டில சத்தம் வருது, இது நார்மலா?",
  "என் பேக் ஸ்டிஃப்பா இருக்கு.",
  "muttu oru madhiri irukku",
  "There is a clicking sound in my left shoulder", "my knees feel funny on the stairs", "I think there is something wrong with my hip", "is my elbow supposed to feel like this?", "my back does not feel right", "a stiff neck again", "my knee is making a noise", "my wrist is really stiff today, can I do planks?",
  "My ankle feels unstable in lunges", "do push-ups with a bad shoulder", "my hips feel tight and odd", "मेरे घुटने में क्लिक की आवाज़ आती है", "गर्दन अकड़ी हुई है", "पीठ में कुछ अजीब सा है", "मेरी नेक स्टिफ है", "कंधा ठीक नहीं लग रहा", "ghutne se awaaz aati hai", "meri back ajeeb lag rahi hai",
  "முதுகு ஒரு மாதிரி இருக்கு", "தோள்பட்டை சரியில்ல", "முழங்கால்ல சத்தம் வருது", "என் நெக் ஸ்டிஃப்பா இருக்கு", "mutti la satham varudhu", "kazhuthu stiff ah irukku", "my knee sounds crunchy", "my shoulder feels loose", "my chest feels funny",
];
const ORDINARY = [
  "My legs are burning.",
  "Arms are sore from yesterday.",
  "My abs are on fire.",
  "My thighs feel heavy after lunges.",
  "My squat depth feels weird.",
  "The plank felt strange at first, then fine.",
  "My muscles are stiff from the workout yesterday.",
  "That was hard, I am sweating a lot.",
  "Lunges feel funny, I laughed a lot.",
  "My shoulders burn in the plank.",
  "My back is straight now.",
  "I am back, and it feels weird to train again.",
  "I kept my knees behind my toes.",
  "Is it normal to be so tired?",
  "Is it normal to be sore after the first day?",
  "पैर जल रहे हैं।",
  "आज बहुत थक गया।",
  "आज मसल्स थोड़े टाइट हैं, पर मज़ा आया।",
  "बाइसेप्स में अच्छा बर्न है।",
  "स्क्वाट अजीब लगा, पहली बार था।",
  "pair thak gaye, par maza aaya",
  "कल की वजह से हाथ थोड़े भारी हैं।",
  "கால் எரியுது, ஆனா சூப்பர்.",
  "ரொம்ப டயர்டா இருக்கு.",
  "பிளாங்க் ஒரு மாதிரி இருந்துச்சு, ஆனா முடிச்சேன்.",
  "கை நடுங்குச்சு, ஆனா முடிச்சேன்.",
  "இன்னைக்கு செம வொர்க்அவுட்.",
  "thighs la nalla burn",
  "konjam sore, aana okay",
  "Is it normal that my knees go over my toes?", "my squat felt weird", "shoulder press feels weird", "my shoulder press felt funny", "hip thrusts are strange", "back straight, core tight", "keep your elbows locked", "my back is flat on the floor", "I came back and the app looked strange", "the back button is weird", "my knee is not stiff",
  "is it normal to sweat this much?", "my knees are fine", "my hips were low in the plank", "chest day was fun", "funny story, my cat sat on my back", "the noise in the gym was bad", "keep the neck long", "my legs feel weird after squats", "are my knees okay in the squat?", "पीठ सीधी रखी", "घुटने पंजों के पीछे रखे", "आज मज़ा आया", "घुटने मोड़कर पुश अप किए", "முதுகு நேரா வச்சேன்", "முட்டிய மடக்கி பண்ணேன்", "இந்த மாதிரி முதுகு வச்சா சரியா?", "mutta saptu workout pannen", "push-ups on my knees felt good", "wrong move, I did the hip bridge", "my back and shoulders are sweaty", "the music was too loud for my neck of the woods", "did knee push-ups, not easy", "neck rolls, not bad",
];

it.each([...MISSED, ...ODD])('asks about a place that feels odd: %s', (words) => {
  expect(painWords(words)).not.toBeNull();
  expect(isPlainQuestion(words)).toBe(false);
});
it.each(ORDINARY)('has no pain in ordinary effort, form or another thing: %s', (words) => expect(painWords(words)).toBeNull());
it('knows the place, and an odd chest is urgent', () => {
  expect(painWords('my knee clicks')).toEqual({ area: 'knee', urgent: false });
  expect(painWords('my chest feels funny')).toMatchObject({ urgent: true });
});
