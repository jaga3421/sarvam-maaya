import { toWav } from "@/domain/commands";
import { unlessAborted } from "./abort";
import { openMicrophone } from "./microphone";
import { COMMANDS, cutPieces, type PieceLimits } from "./pieces";
import { unlockSound } from "./sound";

/** Without any sound for so long, not even silence, the page is deaf. An iPhone does that after a phone call. */
const DEAF_MS = 4_000;

interface Extras {
  limits?: PieceLimits;
  /** Aborted just before `signal`: gives what the person is still saying as a last piece. */
  finish?: AbortSignal;
  /** How loud it is now, from 0 to 1, about 50 times a second. */
  onLevel?: (level: number) => void;
}

/** Speech rarely has a mean level above a quarter of the largest possible one. */
const LEVEL_GAIN = 4;

/**
 * Listens for short pieces of speech until the signal is aborted, which also turns the microphone off. `onPiece` gets
 * each one as WAV, with what `onStart` returned when the person began to speak. Rejects when it cannot listen.
 */
export async function listenForPieces<Mark>(signal: AbortSignal, onStart: () => Mark, onPiece: (sound: Blob, mark: Mark) => void, onOpen: () => void, { limits = COMMANDS, finish, onLevel }: Extras = {}): Promise<never> {
  const context = unlockSound();
  if (!context?.audioWorklet) throw new Error("no worklet");
  await unlessAborted(signal, context.audioWorklet.addModule("/pieces-worklet.js"));
  const stream = await openMicrophone(signal);
  const [source, worklet] = [context.createMediaStreamSource(stream), new AudioWorkletNode(context, "pieces", { numberOfOutputs: 0 })];
  let mark: Mark;
  const cut = cutPieces(context.sampleRate, (samples) => onPiece(new Blob([toWav(samples)], { type: "audio/wav" }), mark), () => {
    mark = onStart();
  }, limits);
  let lastAt = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    return await unlessAborted(signal, new Promise<never>((_, reject) => {
      worklet.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        lastAt = Date.now();
        if (signal.aborted) return;
        cut(data);
        onLevel?.(Math.min(1, Math.sqrt(data.reduce((sum, one) => sum + one * one, 0) / data.length) * LEVEL_GAIN));
      };
      timer = setInterval(() => Date.now() - lastAt > DEAF_MS && reject(new Error("deaf")), 1_000);
      stream.getTracks().forEach((track) => track.addEventListener("ended", () => reject(new Error("microphone gone"))));
      finish?.addEventListener("abort", () => !signal.aborted && cut.finish(), { once: true });
      source.connect(worklet);
      onOpen();
    }));
  } finally {
    clearInterval(timer);
    worklet.port.onmessage = null;
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
  }
}
