import type { FormFields } from "@/domain/form-fields";

/** So many failures one after the other, and typing is the better way. */
const MOST_FAILURES = 3;

export type SpokenNews =
  | { kind: "heard" }
  /** Only what is new since the last time. */
  | { kind: "fields"; fields: FormFields }
  | { kind: "urgent" }
  /** Words, but nothing for this page. */
  | { kind: "nothing" }
  /** Sound without words. */
  | { kind: "unclear" }
  /** One request failed. The next one may work. */
  | { kind: "missed" }
  | { kind: "over"; why: "today" | "service" };

interface Options {
  hear: (piece: Blob) => Promise<{ words: string }>;
  read: (words: string) => Promise<{ fields: FormFields; isUrgent: boolean }>;
  /** Whether this failure means that nothing more will work today. */
  isUsedUp: (error: unknown) => boolean;
  tell: (news: SpokenNews) => void;
  /** Aborted: nothing is asked or told any more. */
  signal: AbortSignal;
  mostWords: number;
}

/** The end of the words, cut at a space. */
export function lastWords(words: string, most: number): string {
  if (words.length <= most) return words;
  const end = words.slice(-most);
  const isWhole = words[words.length - most - 1] === " ";
  const space = end.indexOf(" ");
  return (isWhole || space < 0 ? end : end.slice(space + 1)).trim();
}

const isNew = (before: FormFields, [key, value]: [string, unknown]): boolean =>
  value !== undefined && JSON.stringify(before[key as keyof FormFields]) !== JSON.stringify(value);

/**
 * Makes fields out of pieces of speech while the person still talks. All words since the tap are read together, because
 * "born on 28 December" and "1990" can come in two pieces, and "no, Chennai" needs what was before it.
 */
export function spokenForm({ hear, read, isUsedUp, tell, signal, mostWords }: Options) {
  const waiting: Blob[] = [];
  let said = "";
  let known: FormFields = {};
  let failures = 0;
  let [isHearing, isReading, hasNewWords, isOver] = [false, false, false, false];
  let whenIdle: (() => void)[] = [];

  const isEnded = () => isOver || signal.aborted;
  const settle = () => {
    if (!isEnded() && (isHearing || isReading || waiting.length > 0)) return;
    whenIdle.forEach((tellIdle) => tellIdle());
    whenIdle = [];
  };
  const failed = (error: unknown) => {
    if (isEnded()) return;
    const why = isUsedUp(error) ? "today" : ++failures >= MOST_FAILURES ? "service" : null;
    isOver = why !== null;
    tell(why ? { kind: "over", why } : { kind: "missed" });
  };

  const readAll = async () => {
    if (isReading) return;
    isReading = true;
    while (hasNewWords && !isEnded()) {
      hasNewWords = false;
      try {
        const { fields, isUrgent } = await read(said);
        if (isEnded()) break;
        failures = 0;
        const fresh = Object.fromEntries(Object.entries(fields).filter((field) => isNew(known, field))) as FormFields;
        known = { ...known, ...fresh };
        if (Object.keys(fresh).length > 0) tell({ kind: "fields", fields: fresh });
        else if (Object.keys(fields).length === 0 && !isUrgent && !hasNewWords) tell({ kind: "nothing" });
        if (isUrgent) {
          isOver = true;
          tell({ kind: "urgent" });
        }
      } catch (error) {
        failed(error);
      }
    }
    isReading = false;
    settle();
  };

  /** One after the other, so that the words stay in order. */
  const hearAll = async () => {
    if (isHearing) return;
    isHearing = true;
    for (let piece = waiting.shift(); piece && !isEnded(); piece = waiting.shift()) {
      try {
        const words = (await hear(piece)).words.trim();
        if (isEnded()) break;
        tell({ kind: words ? "heard" : "unclear" });
        if (!words) {
          failures = 0;
          continue;
        }
        said = lastWords(`${said} ${words}`.trim(), mostWords);
        hasNewWords = true;
        void readAll();
      } catch (error) {
        failed(error);
      }
    }
    isHearing = false;
    settle();
  };

  signal.addEventListener("abort", settle, { once: true });
  return {
    add(piece: Blob): void {
      if (isEnded()) return;
      waiting.push(piece);
      void hearAll();
    },
    /** Resolves when everything that was said so far is in the form, or when it is over. */
    idle: (): Promise<void> => new Promise((resolve) => {
      whenIdle.push(resolve);
      settle();
    }),
  };
}
