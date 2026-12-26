import { unlockSound } from "./sound";

const LEVEL_EVERY_MS = 100;
// Speech rarely has a mean level above a quarter of the largest possible one.
const LEVEL_GAIN = 4;

/** What this browser can record: WebM on Android and on computers, MP4 on an iPhone. Null when it cannot record. */
export const noteFormat = (): string | null =>
  typeof MediaRecorder === "undefined" ? null
    : ["audio/webm;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type)) ?? null;

function meter(stream: MediaStream, onLevel: (level: number) => void): () => void {
  const context = unlockSound();
  if (!context) return () => {};
  const [source, analyser] = [context.createMediaStreamSource(stream), context.createAnalyser()];
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    onLevel(Math.min(1, Math.sqrt(samples.reduce((sum, one) => sum + one * one, 0) / samples.length) * LEVEL_GAIN));
  }, LEVEL_EVERY_MS);
  return () => {
    clearInterval(timer);
    source.disconnect();
  };
}

/**
 * Records until `stop` is aborted, or until the microphone goes away by itself. The recording lives only in memory.
 * Does not turn the microphone off: that belongs to whoever opened it.
 */
export function recordNote(stream: MediaStream, format: string, stop: AbortSignal, onLevel: (level: number) => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const recorder = new MediaRecorder(stream, { mimeType: format });
    const parts: Blob[] = [];
    const endMeter = meter(stream, onLevel);
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.onstop = () => {
      endMeter();
      resolve(new Blob(parts, { type: format.split(";")[0] }));
    };
    recorder.onerror = () => {
      endMeter();
      reject(new Error("recorder"));
    };
    recorder.start();
    stop.addEventListener("abort", () => recorder.state !== "inactive" && recorder.stop(), { once: true });
  });
}
