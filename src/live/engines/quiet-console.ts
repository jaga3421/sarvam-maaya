// The voice SDK prints the signed address, the transcript and whole messages to the console.
// Development is not an exception: Next.js can copy the browser's console into the terminal.

const SILENT = ["log", "info", "debug"] as const;
const FILTERED = ["warn", "error"] as const;

let users = 0;
let original: Pick<Console, (typeof SILENT)[number] | (typeof FILTERED)[number]> | null = null;

const isFromSdk = (first: unknown): boolean => typeof first === "string" && /^(?:\[SDK\]|Raw message:)/.test(first);

/** Keeps the SDK out of the console until the returned function is called. Two calls may overlap for a moment. */
export function quietConsole(): () => void {
  if (users++ === 0) {
    const { log, info, debug, warn, error } = console;
    original = { log, info, debug, warn, error };
    for (const name of SILENT) console[name] = () => {};
    for (const name of FILTERED) {
      const print = original[name];
      console[name] = (...args: unknown[]) => {
        if (!isFromSdk(args[0])) print.apply(console, args);
      };
    }
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--users === 0 && original) Object.assign(console, original);
  };
}
