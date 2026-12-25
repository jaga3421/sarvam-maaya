// The one audio context of the page. Browsers let it play only after a tap has resumed it.

let context: AudioContext | null = null;

/** Call this inside a tap. Null when the browser has no sound. */
export function unlockSound(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  try {
    context ??= new AudioContext();
    // Not waited for: without a sound device this can stay open for ever.
    if (context.state !== "running") void context.resume().catch(() => {});
  } catch {
    return null;
  }
  return context;
}

const RING_EVERY_MS = 2_400;
const TONES = [[587, 0], [740, 0.28]] as const;
const BUZZ = [400, 200, 400];

/** A soft two-tone ring, if a tap has unlocked the sound before, and a buzz where the phone can. Returns how to stop. */
export function startRinging(): () => void {
  let playing: OscillatorNode[] = [];
  const ringOnce = () => {
    // Browsers refuse a buzz before the first tap, and say so in the console.
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(BUZZ);
    if (context?.state !== "running") return;
    const { currentTime, destination } = context;
    playing = TONES.map(([pitch, after]) => {
      const [tone, volume] = [context!.createOscillator(), context!.createGain()];
      const start = currentTime + after;
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.12, start + 0.04);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.7);
      tone.connect(volume).connect(destination);
      tone.start(start);
      tone.stop(start + 0.7);
      return tone;
    });
  };
  ringOnce();
  const timer = setInterval(ringOnce, RING_EVERY_MS);
  return () => {
    clearInterval(timer);
    playing.forEach((tone) => tone.disconnect());
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(0);
  };
}
