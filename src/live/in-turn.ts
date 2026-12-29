/** The part of an error that says whether another try can help. */
const canHelp = (error: unknown): boolean => (error as { retryable?: unknown } | null)?.retryable !== false;

interface Options<Piece> {
  /** Aborted, nothing more is sent. */
  signal: AbortSignal;
  mostAtOnce?: number;
  send: (piece: Piece) => Promise<void>;
  /** The piece is lost: a second try has failed too, or could not help. */
  onLost: (error: unknown) => void;
}

export interface Turns<Piece> { add: (piece: Piece) => void; clear: () => void }

/**
 * Sends pieces of speech, a few at once and the others in their turn. None is dropped while it waits, because any of them
 * can be the one that says that something hurts. A failed one is tried once more. `clear` drops those that wait, for when
 * no answer will come any more.
 */
export function inTurn<Piece>({ signal, mostAtOnce = 2, send, onLost }: Options<Piece>): Turns<Piece> {
  const waiting: Piece[] = [];
  let atOnce = 0;
  const attempt = async (piece: Piece) => {
    try {
      await send(piece);
    } catch (error) {
      if (signal.aborted) return;
      if (!canHelp(error)) return onLost(error);
      await send(piece).catch((again: unknown) => {
        if (!signal.aborted) onLost(again);
      });
    }
  };
  const add = (piece: Piece) => {
    waiting.push(piece);
    if (atOnce >= mostAtOnce) return;
    atOnce++;
    void (async () => {
      for (let next = waiting.shift(); next !== undefined && !signal.aborted; next = waiting.shift()) await attempt(next);
      atOnce--;
    })();
  };
  return { add, clear: () => void waiting.splice(0) };
}
