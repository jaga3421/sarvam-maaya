const LONGEST_MS = 8_000;

/** Says a short English text with the voice of the phone. Ends when it was said, or at once when the phone cannot speak. */
export function say(text: string, signal: AbortSignal): Promise<void> {
  if (typeof speechSynthesis === "undefined" || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      speechSynthesis.cancel();
      resolve();
    };
    // Some browsers never tell that they are ready.
    const timer = setTimeout(end, LONGEST_MS);
    signal.addEventListener("abort", end, { once: true });
    const words = new SpeechSynthesisUtterance(text);
    words.lang = "en-IN";
    words.onend = words.onerror = end;
    speechSynthesis.speak(words);
  });
}
