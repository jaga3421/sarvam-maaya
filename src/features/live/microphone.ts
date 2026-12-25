import type { AnswerRequest } from "@/contracts/calls";

// Longer than this and the ring itself runs out.
const ASK_MS = 25_000;

export interface Microphone { state: AnswerRequest["mic"]; stream: MediaStream | null }

const stopAll = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());

/** Asks for the microphone. Call it inside the tap. The caller lets go of the stream. */
export async function askForMicrophone(): Promise<Microphone> {
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  if (!devices) return { state: "missing", stream: null };
  let isLate = false;
  const asked = devices.getUserMedia({ audio: true }).then<Microphone>((stream) => {
    if (isLate) stopAll(stream);
    return { state: "granted", stream };
  });
  const late = new Promise<Microphone>((resolve) => setTimeout(() => {
    isLate = true;
    resolve({ state: "denied", stream: null });
  }, ASK_MS));
  try {
    const answer = await Promise.race([asked, late]);
    return answer;
  } catch (error) {
    const isRefused = error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name);
    return { state: isRefused ? "denied" : "missing", stream: null };
  }
}

/** For a call that cannot go live: nobody is asked for a microphone that would not be used. */
export const NOT_ASKED: Microphone = { state: "not_asked", stream: null };

export const letGo = ({ stream }: Microphone): void => {
  if (stream) stopAll(stream);
};
