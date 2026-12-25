import { unlockSound } from "@/live/sound";

const TONES = { go: [660], over: [880, 1175] } as const;
const SECONDS = 0.22;

/** A short tone for someone who cannot see the screen. A tap must have unlocked the sound before. */
export function playTone(which: keyof typeof TONES): void {
  const context = unlockSound();
  if (context?.state !== "running") return;
  TONES[which].forEach((pitch, index) => {
    const [tone, volume] = [context.createOscillator(), context.createGain()];
    const start = context.currentTime + index * SECONDS;
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.3, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, start + SECONDS);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + SECONDS);
  });
}
