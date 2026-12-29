/** So long a pause ends what somebody says. Shorter ones are only for thinking. [TUNE] */
const PAUSE_MS = 1_600;
/** Nobody has begun to speak for so long: the talk is over. */
const NOBODY_MS = 12_000;
/** How loud speech is, compared with the sound of the room, and at least. The level goes from 0 to 1. [TUNE] */
const LOUD = { start: 3, stay: 2, least: 0.04 };
/** A click or a cough is shorter. */
const BEGIN_MS = 200;
/** A quiet room, before we know it. */
const ROOM = 0.01;
/** Long speech must not count as the sound of the room. */
const LOUDEST_ROOM = 0.08;
/** The room gets louder in our eyes only slowly, and quieter at once. */
const RISE_PER_SECOND = 1.15;

export type Heard = "waiting" | "speaking" | "over" | "nobody";

/** Tells from the level of the microphone when somebody has finished a sentence. Give it each level with its time. */
export function endOfSpeech(startMs: number): (level: number, nowMs: number) => Heard {
  let room = ROOM;
  let [lastMs, lastLoudMs] = [startMs, startMs];
  let loudMs = 0;
  let isSpeaking = false;
  return (level, nowMs) => {
    const passed = Math.max(0, nowMs - lastMs);
    lastMs = nowMs;
    const isLoud = level > Math.max(LOUD.least, room * (isSpeaking ? LOUD.stay : LOUD.start));
    room = Math.max(ROOM, Math.min(LOUDEST_ROOM, level, room * RISE_PER_SECOND ** (passed / 1_000)));
    if (isLoud) {
      loudMs += passed;
      lastLoudMs = nowMs;
      if (loudMs >= BEGIN_MS) isSpeaking = true;
    } else if (!isSpeaking) loudMs = 0;
    if (isSpeaking) return nowMs - lastLoudMs >= PAUSE_MS ? "over" : "speaking";
    return nowMs - startMs >= NOBODY_MS ? "nobody" : "waiting";
  };
}
