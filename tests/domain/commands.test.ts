import { describe, expect, it } from 'vitest';
import { commandIn, COMMANDS, isLong, isPiece, KEYTERMS, listeningFor, ownCommands, PIECE, PIECE_BYTES, toWav } from '@/domain/commands';

describe('a command', () => {
  it.each([
    ['Done.', 'done'], ['I\u2019m done!', 'done'], ['Next', 'next'], ['Rest more.', 'rest_more'], ['How many left?', 'left'],
    ['Stop!', 'stop'], ['Stop, stop, stop!', 'stop'], ['It hurts.', 'hurts'], ['It hurts! It hurts!', 'hurts'], ['  DONE ', 'done'],
  ])('is found in "%s"', (said, command) => expect(commandIn(said)).toBe(command));

  it.each([
    '', '...', 'Not done.', 'I am not done.', 'Do not stop.', 'Don\u2019t stop', 'Nonstop', 'Unstoppable', 'Next time', 'What is next?', 'Well done',
    'Done done', 'Next, next', 'It does not hurt.', 'It doesn\u2019t hurt anymore', 'No pain.', 'Nothing hurts', 'Now', 'How', 'Slow down', 'Rest', 'Please do not stop', 'Non stop please', 'Done. Stop.', 'stopstop', 'One more',
  ])('is not in "%s"', (said) => expect(commandIn(said)).toBeNull());

  it.each([
    'My knee hurts', 'Ouch, my back!', 'Ow!', 'My chest hurts', 'Stop, it hurts', 'It does not hurt there, it hurts here', 'I feel dizzy',
    // As the speech service wrote them on 26 December, and in their own script.
    'Mutti valikkudhu.', 'Valikkudhu.', 'Ghutne mein dard hai.', 'Dard ho raha hai.', 'முட்டி வலிக்குது.', 'घुटने में दर्द है।',
  ])('for pain is found anywhere, as in "%s"', (said) => expect(commandIn(said)).toBe('hurts'));

  // As the speech service wrote them on 27 December, when it listened for that language.
  it.each([
    ['முடிஞ்சது.', 'done'], ['முடித்துட்டேன்.', 'done'], ['டான்.', 'done'], ['அடுத்தது.', 'next'], ['நெக்ஸ்ட்.', 'next'], ['இன்னும் கொஞ்சம் ரெஸ்ட்.', 'rest_more'],
    ['இன்னும் எத்தனை?', 'left'], ['நிறுத்து.', 'stop'], ['நிறுத்து, நிறுத்து!', 'stop'], ['ஸ்டாப்.', 'stop'], ['வலிக்குது.', 'hurts'],
    ['हो गया।', 'done'], ['डन।', 'done'], ['अगला।', 'next'], ['थोड़ा और आराम।', 'rest_more'], ['कितने बाकी हैं?', 'left'], ['बंद करो।', 'stop'], ['स्टॉप।', 'stop'], ['दर्द हो रहा है।', 'hurts'],
  ])('is found in "%s"', (said, command) => expect(commandIn(said)).toBe(command));
  it.each(['இன்னும் முடியல', 'அடுத்த வாரம்', 'நிறுத்தாதே', 'अभी नहीं हो गया', 'मत रुको', 'अगला हफ्ता'])('is not in "%s"', (said) => expect(commandIn(said)).toBeNull());

  it.each([
    ['Okay, done.', 'done'], ['Done Maya.', 'done'], ['हाँ, हो गया।', 'done'], ['हो गए 2।', 'done'], ['कर लिया।', 'done'], ['2 முடிஞ்சது.', 'done'], ['ஆச்சு.', 'done'], ['சரி, பண்ணிட்டேன்.', 'done'],
    ['Next one, please.', 'next'], ['Okay, how many left?', 'left'], ['हाँ, अगला।', 'next'],
  ])('is found beside small words in "%s"', (said, command) => expect(commandIn(said)).toBe(command));
  it.each(['Done?', 'Okay, done?', 'Not done yet', 'Is it done now', 'Almost done', 'Next week', 'yes', 'रुको।', 'प्लीज़ रुको।', 'Wait', 'No pain at all', 'कोई दर्द नहीं।', 'வலி இல்லை.'])('is not in "%s", nor pain', (said) => expect(commandIn(said)).toBeNull());
  it.each(['No pain, only in my knee', 'लग गई मुझे।', 'घुटने में तकलीफ़ है।', 'இடுப்பு பிடிச்சிடுச்சு.', 'அடிபட்டுடுச்சு.', 'நோவுது.'])('is pain in "%s"', (said) => expect(commandIn(said)).toBe('hurts'));

  it.each(['Please stop.', 'Stop, please.', 'Stop it.', 'Stop now!', 'No, stop!', 'Please stop the workout', 'ப்ளீஸ் ஸ்டாப்.', 'ஸ்டாப், ப்ளீஸ்.', 'ஸ்டாப் இட்.', 'ப்ளீஸ் நிறுத்துங்க', 'प्लीज़ स्टॉप।', 'स्टॉप प्लीज़।', 'स्टॉप इट।', 'रुक जाओ।'])(
    'for stop is found in "%s"', (said) => expect(commandIn(said)).toBe('stop'));

  // The ones in Tamil and Hindi letters are as the speech service wrote them on 29 December, also when English was spoken.
  it.each([
    'My back is sore.', 'My back aches.', 'My knee is killing me.', 'My knee is stinging.', 'Something popped in my knee.', 'uh, my knee.', 'Ah! My knee!', 'I feel sick.', 'Help.', 'Help me please.',
    'A stretch for my sore back.', 'My knee\u2019s burning.', 'I twisted my ankle.', 'I have a cramp.', 'My hand is numb.', 'I cannot breathe.', 'My shoulder is burning', 'My chest is sore', 'My neck is stiff',
    'I pulled something', 'I am not okay', 'I can\u2019t move my arm', 'I feel like throwing up', 'Aiyo!', 'my legs are killing me', 'My knee just gave way', 'Stop, my knee',
    'மை பேக் இஸ் சோர்.', 'மை பேக் ஏக்ஸ்.', 'மை நீ இஸ் கில்லிங் மீ.', 'மை நீ இஸ் ஸ்டிங்கிங்.', 'சம்திங் பாப்ட் இன் மை நீ.', 'அ, மை நீ.', 'ஐ ஃபீல் சிக்.', 'ஹெல்ப்.', 'ஹெல்ப் மீ ப்ளீஸ்.', 'மை நீஸ் பர்னிங்.',
    'ஐ ட்விஸ்டட் மை அங்கிள்.', 'ஐ ஹேவ் அ க்ராம்ப்.', 'மை ஹேண்ட் இஸ் நம்.', 'ஐ கேன் நாட் பிரீத்.', 'முட்டி எரியுது.', 'வாந்தி வர மாதிரி இருக்கு.', 'ஐயோ, என் முட்டி!', 'என் முட்டி', 'மை நெக் இஸ் ஸ்டிஃப்.', 'ஐ ஃபீல் ஃபேன்ட்.', 'ஐ ஃபீல் டிஸி.', 'மை ஷோல்டர் ஹர்ட்ஸ்.', 'கபாத்துங்க.', 'முதுகு பிடிச்சுக்கிச்சு',
    'माय बैक इज सोर।', 'माय बैक एक्स।', 'माय नी इज किलिंग मी।', 'माय नी इज़ स्टिंगिंग।', 'समथिंग पॉप्ड इन माय नी।', 'अह, माय नी।', 'आई फील सिक।', 'हेल्प।', 'हेल्प मी प्लीज़।', 'अ स्ट्रेच फॉर माय सोर बैक।',
    'मेरी कमर अकड़ गई है।', 'घुटने में जलन हो रही है।', 'उल्टी जैसा लग रहा है।', 'बचाओ।', 'आह, मेरा घुटना।', 'औच।', 'माय नेक इज स्टिफ।', 'आई फील डिज़ी।', 'माय शोल्डर हर्ट्स।', 'माय रिस्ट इज़ इन पेन।', 'पैर में मोच आ गई।',
  ])('for pain is found in "%s"', (said) => expect(commandIn(said)).toBe('hurts'));

  // What training feels like, and what people say in it.
  it.each([
    'My legs are burning.', 'My shoulders are burning', 'My legs are sore', 'I can feel the burn', 'Squats are killing it.', 'These squats are killing me', 'I am on fire', 'I am tired', 'Can you help me with squats?',
    'My back is straight', 'Knee push-ups', 'Hands behind my back', 'A stretch for my back', 'I popped in', 'Is my knee fine?', 'Lower back stretch', 'Hip thrusts', 'Head up', 'This is hard', 'I am at home', 'Calf raises',
    'மை லெக்ஸ் ஆர் பர்னிங்.', 'ஸ்க்வாட்ஸ் ஆர் கில்லிங் இட்.', 'நீ நம் வீடு', 'அம்மா', 'மை பேக்பேக்', 'कमर सीधी', 'नमस्ते', 'मदद कैसे करते हो',
  ])('for pain is not in "%s"', (said) => expect(commandIn(said)).toBeNull());

  it('has words in Tamil and Hindi, and every other language is heard in English', () => {
    for (const code of ['ta', 'hi'] as const) {
      expect(ownCommands(code)!.map(commandIn)).toEqual(COMMANDS);
      const { language, terms } = listeningFor(code);
      expect([language, terms.length <= 50, terms.every((term) => term.length <= 64)]).toEqual([`${code}-IN`, true, true]);
    }
    for (const code of ['en', 'bn', 'or'] as const) expect([ownCommands(code), listeningFor(code)]).toEqual([null, { language: 'en-IN', terms: KEYTERMS }]);
  });

  it('is told to the speech service in at most 50 short terms', () => {
    expect(KEYTERMS.map(commandIn)).toEqual(['done', 'next', 'rest_more', 'left', 'stop', 'hurts', 'hurts', 'hurts', 'hurts', 'hurts']);
    expect(KEYTERMS.every((term) => term.length <= 64)).toBe(true);
  });
});

describe('a piece', () => {
  const piece = toWav(Float32Array.of(0, 1, -1, 2));
  it('is a WAV file with whole 16-bit samples', () => {
    expect(new TextDecoder().decode(piece.subarray(0, 4))).toBe('RIFF');
    expect([...new Int16Array(piece.slice(44).buffer)]).toEqual([0, 32_767, -32_767, 32_767]);
    expect(isPiece(piece)).toBe(true);
  });
  it('is at most 10 seconds long, and nothing else', () => {
    const longest = toWav(new Float32Array(PIECE.rate * PIECE.seconds));
    expect([longest.length, isPiece(longest)]).toEqual([PIECE_BYTES, true]);
    expect(isPiece(toWav(new Float32Array(PIECE.rate * PIECE.seconds + 1)))).toBe(false);
    expect([isLong(toWav(new Float32Array(PIECE.rate * 4))), isLong(toWav(new Float32Array(PIECE.rate * 4 + 1)))]).toEqual([false, true]);
    expect(isPiece(toWav(new Float32Array(PIECE.rate * 12)), 12)).toBe(true);
    expect(isPiece(toWav(new Float32Array(PIECE.rate * 12 + 1)), 12)).toBe(false);
    expect(isPiece(new Uint8Array(500))).toBe(false);
    expect(isPiece(toWav(new Float32Array(0)))).toBe(false);
    // A lower rate would make the same number of bytes last longer.
    const slow = piece.slice();
    slow[24] = 0x40;
    slow[25] = 0x1f;
    expect(isPiece(slow)).toBe(false);
  });
});
