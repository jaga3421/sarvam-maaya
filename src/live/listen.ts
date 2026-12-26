import { toWav } from "@/domain/commands";
import { unlessAborted } from "./abort";
import { openMicrophone } from "./microphone";
import { cutPieces } from "./pieces";
import { unlockSound } from "./sound";

/** Without any sound for so long, not even silence, the page is deaf. An iPhone does that after a phone call. */
const DEAF_MS = 4_000;

/**
 * Listens for short pieces of speech until the signal is aborted, which also turns the microphone off. `onPiece` gets
 * each one as WAV, with what `onStart` returned when the person began to speak. Rejects when it cannot listen.
 */
export async function listenForPieces<Mark>(signal: AbortSignal, onStart: () => Mark, onPiece: (sound: Blob, mark: Mark) => void, onOpen: () => void): Promise<never> {
  const context = unlockSound();
  if (!context?.audioWorklet) throw new Error("no worklet");
  await unlessAborted(signal, context.audioWorklet.addModule("/pieces-worklet.js"));
  const stream = await openMicrophone(signal);
  const [source, worklet] = [context.createMediaStreamSource(stream), new AudioWorkletNode(context, "pieces", { numberOfOutputs: 0 })];
  let mark: Mark;
  const cut = cutPieces(context.sampleRate, (samples) => onPiece(new Blob([toWav(samples)], { type: "audio/wav" }), mark), () => {
    mark = onStart();
  });
  let lastAt = Date.now();
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    return await unlessAborted(signal, new Promise<never>((_, reject) => {
      worklet.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        lastAt = Date.now();
        if (!signal.aborted) cut(data);
      };
      timer = setInterval(() => Date.now() - lastAt > DEAF_MS && reject(new Error("deaf")), 1_000);
      stream.getTracks().forEach((track) => track.addEventListener("ended", () => reject(new Error("microphone gone"))));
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
