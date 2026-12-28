import { describe, expect, it } from 'vitest';
import { commandIn, COMMANDS, isPiece, KEYTERMS, listeningFor, ownCommands, PIECE, PIECE_BYTES, toWav } from '@/domain/commands';

describe('a command', () => {
  it.each([
    ['Done.', 'done'], ['I\u2019m done!', 'done'], ['Next', 'next'], ['Rest more.', 'rest_more'], ['How many left?', 'left'],
    ['Stop!', 'stop'], ['Stop, stop, stop!', 'stop'], ['It hurts.', 'hurts'], ['It hurts! It hurts!', 'hurts'], ['  DONE ', 'done'],
  ])('is found in "%s"', (said, command) => expect(commandIn(said)).toBe(command));

  it.each([
    '', '...', 'Not done.', 'I am not done.', 'Do not stop.', 'Don\u2019t stop', 'Nonstop', 'Unstoppable', 'Next time', 'What is next?', 'Well done',
    'Done done', 'Next, next', 'It does not hurt.', 'It doesn\u2019t hurt anymore', 'No pain.', 'Nothing hurts', 'Now', 'How', 'Slow down', 'Rest', 'Stop it', 'Done. Stop.', 'stopstop', 'One more',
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
    ['हो गया।', 'done'], ['डन।', 'done'], ['अगला।', 'next'], ['थोड़ा और आराम।', 'rest_more'], ['कितने बाकी हैं?', 'left'], ['रुको।', 'stop'], ['स्टॉप।', 'stop'], ['दर्द हो रहा है।', 'hurts'],
  ])('is found in "%s"', (said, command) => expect(commandIn(said)).toBe(command));
  it.each(['இன்னும் முடியல', 'அடுத்த வாரம்', 'நிறுத்தாதே', 'अभी नहीं हो गया', 'मत रुको', 'अगला हफ्ता'])('is not in "%s"', (said) => expect(commandIn(said)).toBeNull());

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
  it('is at most 4 seconds long, and nothing else', () => {
    const longest = toWav(new Float32Array(PIECE.rate * PIECE.seconds));
    expect([longest.length, isPiece(longest)]).toEqual([PIECE_BYTES, true]);
    expect(isPiece(toWav(new Float32Array(PIECE.rate * PIECE.seconds + 1)))).toBe(false);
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
