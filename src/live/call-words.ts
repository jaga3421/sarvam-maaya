import type { FinishRequest } from "@/contracts/calls";

type Line = NonNullable<FinishRequest["transcript"]>[number];

const MOST_LINES = 80;
const MOST_LETTERS = 400;
/** A closing page can send 64 KB at most, and the end of the call must get through. A call has a tenth of this. */
const MOST_BYTES = 30_000;

/**
 * The words of one live call, only in memory. The server reads them once when the voice service tells it nothing, and
 * nobody keeps them.
 */
export function callWords() {
  const lines: Line[] = [];
  return {
    add({ who, text }: Line) {
      const last = lines.at(-1);
      // A sentence can come again and again while it grows.
      if (last?.who === who && text.startsWith(last.text)) last.text = text;
      else lines.push({ who, text });
    },
    /** The newest ones that fit. */
    get(): Line[] {
      const kept: Line[] = [];
      let bytes = 0;
      for (const { who, text } of lines.slice(-MOST_LINES).toReversed()) {
        const line = { who, text: text.slice(0, MOST_LETTERS) };
        bytes += new TextEncoder().encode(JSON.stringify(line)).length + 1;
        if (bytes > MOST_BYTES) break;
        kept.unshift(line);
      }
      return kept;
    },
  };
}
