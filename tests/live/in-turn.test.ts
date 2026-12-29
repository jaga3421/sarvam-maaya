import { expect, it, vi } from "vitest";
import { inTurn } from "@/live/in-turn";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** A service that answers when the test says so. */
function service() {
  const open: { piece: string; answer: () => void; fail: (error?: unknown) => void }[] = [];
  const send = vi.fn((piece: string) => new Promise<void>((resolve, reject) => {
    open.push({ piece, answer: resolve, fail: (error = new Error("lost")) => reject(error as Error) });
  }));
  return { open, send, sent: () => send.mock.calls.map(([piece]) => piece) };
}

it("sends two at once, and every other piece in its turn, however many there are", async () => {
  const { open, send, sent } = service();
  const { add } = inTurn({ signal: new AbortController().signal, send, onLost: vi.fn() });
  for (const piece of ["a", "b", "c", "my knee hurts", "e"]) add(piece);
  expect(sent()).toEqual(["a", "b"]);
  for (let i = 0; i < 5; i++) {
    open[i]!.answer();
    await settle();
  }
  expect(sent()).toEqual(["a", "b", "c", "my knee hurts", "e"]);
  add("f");
  expect(sent().at(-1)).toBe("f");
});

it("tries a failed piece once more, and tells when it is lost", async () => {
  const { open, send, sent } = service();
  const onLost = vi.fn();
  const { add } = inTurn({ signal: new AbortController().signal, mostAtOnce: 1, send, onLost });
  add("a");
  add("b");
  open[0]!.fail();
  await settle();
  expect(sent()).toEqual(["a", "a"]);
  open[1]!.answer();
  await settle();
  expect(onLost).not.toHaveBeenCalled();
  open[2]!.fail();
  await settle();
  open[3]!.fail();
  await settle();
  expect(sent()).toEqual(["a", "a", "b", "b"]);
  expect(onLost).toHaveBeenCalledTimes(1);
});

it("does not try again what cannot help, and drops what waits when nothing more will be answered", async () => {
  const { open, send, sent } = service();
  const turns = inTurn({ signal: new AbortController().signal, mostAtOnce: 1, send, onLost: () => turns.clear() });
  turns.add("a");
  turns.add("b");
  open[0]!.fail(Object.assign(new Error("resting"), { retryable: false }));
  await settle();
  expect(sent()).toEqual(["a"]);
});

it("sends nothing more after the end", async () => {
  const { open, send, sent } = service();
  const [stop, onLost] = [new AbortController(), vi.fn()];
  const { add } = inTurn({ signal: stop.signal, mostAtOnce: 1, send, onLost });
  add("a");
  add("b");
  stop.abort();
  open[0]!.fail();
  await settle();
  expect(sent()).toEqual(["a"]);
  expect(onLost).not.toHaveBeenCalled();
});
