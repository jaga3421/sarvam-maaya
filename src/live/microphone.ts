import { unlessAborted } from "./abort";

const stop = (stream: MediaStream): void => stream.getTracks().forEach((track) => track.stop());

/**
 * Opens the microphone for as long as the signal lasts. Aborting turns it off, also when the person answers the
 * browser's question only afterwards. So whoever aborts in one place cannot leave a microphone on.
 */
export async function openMicrophone(signal: AbortSignal): Promise<MediaStream> {
  signal.throwIfAborted();
  const opened = navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
    if (signal.aborted) stop(stream);
    else signal.addEventListener("abort", () => stop(stream), { once: true });
    return stream;
  });
  return unlessAborted(signal, opened);
}
