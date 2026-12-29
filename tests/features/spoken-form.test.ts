import { expect, it, vi } from "vitest";
import type { FormFields } from "@/domain/form-fields";
import { lastWords, spokenForm, type SpokenNews } from "@/features/voice/spoken-form";
import { untouched } from "@/features/voice/touched";
import { endingOf, filledText, newsText } from "@/features/voice/words";

const PIECE = new Blob(["x"]);
/** Answers are given one at a time by the test. */
function open<T>() {
  const asked: { resolve: (value: T) => void; reject: (error: unknown) => void }[] = [];
  return { asked, ask: () => new Promise<T>((resolve, reject) => asked.push({ resolve, reject })) };
}
const flush = () => new Promise((resolve) => setTimeout(resolve));

function start() {
  const [hearing, reading, drop] = [open<{ words: string }>(), open<{ fields: FormFields; isUrgent: boolean }>(), new AbortController()];
  const news: SpokenNews[] = [];
  const read = vi.fn<(words: string) => ReturnType<typeof reading.ask>>(reading.ask);
  const form = spokenForm({ hear: hearing.ask, read, isUsedUp: (error) => error === "used up", tell: (one) => news.push(one), signal: drop.signal, mostWords: 600 });
  const heard = async (at: number, words: string) => {
    hearing.asked[at]!.resolve({ words });
    await flush();
  };
  const filled = async (at: number, fields: FormFields, isUrgent = false) => {
    reading.asked[at]!.resolve({ fields, isUrgent });
    await flush();
  };
  return { form, news, read, hearing, reading, drop, heard, filled };
}

it("reads all words so far together, and gives only the fields that are new", async () => {
  const { form, news, read, heard, filled } = start();
  form.add(PIECE);
  await heard(0, "I am Asha, born on 28 December");
  await filled(0, { displayName: "Asha" });
  form.add(PIECE);
  await heard(1, "1990");
  expect(read).toHaveBeenLastCalledWith("I am Asha, born on 28 December 1990");
  await filled(1, { displayName: "Asha", bornOn: "1990-12-28" });
  expect(news.filter(({ kind }) => kind === "fields")).toEqual([
    { kind: "fields", fields: { displayName: "Asha" } }, { kind: "fields", fields: { bornOn: "1990-12-28" } },
  ]);
});

it("hears one piece at a time and reads once at a time, always with the latest words", async () => {
  const { form, read, hearing, heard, filled } = start();
  [1, 2, 3].forEach(() => form.add(PIECE));
  expect(hearing.asked).toHaveLength(1);
  await heard(0, "one");
  await heard(1, "two");
  await heard(2, "three");
  // The first reading is still open, so the rest waits and goes out together.
  expect(read.mock.calls).toEqual([["one"]]);
  await filled(0, {});
  expect(read.mock.calls).toEqual([["one"], ["one two three"]]);
});

it("says when nothing was understood, and when there was nothing for this page", async () => {
  const { form, news, read, heard, filled } = start();
  form.add(PIECE);
  await heard(0, " ");
  expect(read).not.toHaveBeenCalled();
  form.add(PIECE);
  await heard(1, "nice weather");
  await filled(0, {});
  expect(news.map(({ kind }) => kind)).toEqual(["unclear", "heard", "nothing"]);
});

it("ends after three failures one after the other, or at once when today is used up", async () => {
  const { form, news, hearing } = start();
  for (const at of [0, 1, 2]) {
    form.add(PIECE);
    hearing.asked[at]!.reject(new Error("502"));
    await flush();
  }
  form.add(PIECE);
  expect(hearing.asked).toHaveLength(3);
  expect(news).toEqual([{ kind: "missed" }, { kind: "missed" }, { kind: "over", why: "service" }]);

  const other = start();
  other.form.add(PIECE);
  other.hearing.asked[0]!.reject("used up");
  await flush();
  expect(other.news).toEqual([{ kind: "over", why: "today" }]);
});

it("fills the form and then stops for urgent words", async () => {
  const { form, news, hearing, heard, filled } = start();
  form.add(PIECE);
  await heard(0, "my knee and my chest hurt");
  await filled(0, { hurts: ["knee"] }, true);
  expect(news.map(({ kind }) => kind)).toEqual(["heard", "fields", "urgent"]);
  form.add(PIECE);
  expect(hearing.asked).toHaveLength(1);
});

it("is idle only when the last words are in the form", async () => {
  const { form, heard, filled } = start();
  await form.idle();
  let isIdle = false;
  form.add(PIECE);
  void form.idle().then(() => (isIdle = true));
  await heard(0, "Asha");
  expect(isIdle).toBe(false);
  await filled(0, { displayName: "Asha" });
  expect(isIdle).toBe(true);
});

it("tells nothing after it was dropped", async () => {
  const { form, news, drop, heard } = start();
  form.add(PIECE);
  drop.abort();
  await form.idle();
  await heard(0, "Asha");
  expect(news).toEqual([]);
});

it("keeps the last words when there are too many, and cuts none in two", () => {
  expect(lastWords("one two three", 20)).toBe("one two three");
  expect(lastWords("one two three", 9)).toBe("two three");
  expect(lastWords("one two three", 8)).toBe("three");
});

it("names what it filled in, and why there is no microphone", () => {
  expect(filledText({ heightCm: 170, units: { height: "ft" } })).toBe("Filled in: height.");
  expect(filledText({ displayName: "Asha", bornOn: "1990-12-28" })).toBe("Filled in: name, date of birth.");
  expect(endingOf(new DOMException("", "NotAllowedError"))).toBe("refused");
  expect(endingOf(new DOMException("", "NotFoundError"))).toBe("noMicrophone");
  expect(endingOf(new TypeError("mediaDevices"))).toBe("noListening");
  expect(endingOf(new Error("deaf"))).toBe("broken");
});

it("leaves a field alone that was filled in by hand", () => {
  expect(untouched({ displayName: "Asha", bornOn: "1998-05-05" }, new Set(["displayName"]))).toEqual({ bornOn: "1998-05-05" });
});

it("keeps the last words when a reply only repeats what is known", async () => {
  const { form, news, heard, filled } = start();
  form.add(PIECE);
  await heard(0, "I am Asha");
  await filled(0, { displayName: "Asha" });
  form.add(PIECE);
  await heard(1, "yes, Asha");
  await filled(1, { displayName: "Asha" });
  expect(news.map(({ kind }) => kind)).toEqual(["heard", "fields", "heard"]);
});

it("says that typed words stay, and why the microphone is off, also after the last words", () => {
  const name = { kind: "fields", fields: { displayName: "Asha" } } as const;
  expect(newsText({ kind: "fields", fields: {} }, { hasKept: true })).toBe("I kept what you typed.");
  expect(newsText(name, { hasKept: true })).toBe("Filled in: name. I kept what you typed.");
  expect(newsText(name, { isOff: true, why: "quiet" })).toBe("Filled in: name. It was quiet, so the microphone is off. Tap to talk again.");
  expect(newsText({ kind: "missed" })).toBe("That did not get through. Say it again, or type it.");
  expect(newsText({ kind: "missed" }, { isOff: true })).toBe("That did not get through. Tap to talk again, or type it.");
  expect(newsText({ kind: "heard" }, { isOff: true, why: "quiet" })).toBeNull();
});
