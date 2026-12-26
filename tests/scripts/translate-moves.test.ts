import { expect, it, vi } from "vitest";
import { type OwnTexts, TEXTS } from "@/domain/library/own-language";
import { fillIn } from "../../scripts/translate-moves";

const EMPTY: OwnTexts = { isChecked: false, texts: {} };
const all = new Set(TEXTS.flat());
const JOINTS: [RegExp, string][] = [[/knee/i, "முழங்கால்"], [/elbow/i, "முழங்கை"], [/shoulder/i, "தோள்"], [/ankle/i, "கணுக்கால்"], [/wrist/i, "மணிக்கட்டு"], [/chest/i, "மார்பு"]];
/** Keeps the numbers, marks and joints, and puts one Tamil word in front and behind. */
const good = async (text: string) => text.split("\n").map((line) => [
  "அது", ...(line.match(/\d+|\[M\d+\]/g) ?? []), ...JOINTS.flatMap(([joint, own]) => (joint.test(line) ? [own] : [])), "ஆம்.",
].join(" ")).join("\n");
const run = async (old: OwnTexts, translate: (text: string, language: string) => Promise<string> = good) => {
  const mock = vi.fn(translate);
  const lines: string[] = [];
  const next = await fillIn("ta", old, { translate: mock, pause: async () => {}, print: (line) => lines.push(line) });
  return { next, asked: mock.mock.calls.map(([text]) => text), lines };
};

it("fills everything once, and a second run asks for nothing", async () => {
  const { next, asked } = await run(EMPTY);
  expect(Object.keys(next.texts)).toEqual([...all]);
  expect(asked.length).toBeLessThanOrEqual(TEXTS.length);
  expect(asked.join()).not.toMatch(/push-ups|curls/);
  expect(next.texts["7 of 12 push-ups were not deep enough"]).toBe("அது 7 12 push-ups ஆம்");
  const again = await run({ ...next, isChecked: true });
  expect(again.asked).toEqual([]);
  expect(again.next).toEqual({ ...next, isChecked: true });
});

it("asks only for a text that changed, drops the old one, and needs a new check by a speaker", async () => {
  const { next } = await run(EMPTY);
  const { "Stand up tall.": _, ...texts } = next.texts;
  const changed = await run({ isChecked: true, texts: { ...texts, "An older text.": "பழையது." } });
  expect(changed.asked).toEqual(["Stand up straight again."]);
  expect(changed.next).toEqual({ isChecked: false, texts: next.texts });
});

it("asks once more for one text alone, and leaves it in English when that is wrong too", async () => {
  const { next, asked, lines } = await run(EMPTY, async (text) => (text.includes("[M1]") ? "no" : good(text)));
  expect(asked).toContain("7 of 12 [M1] were not deep enough");
  expect(next.texts).not.toHaveProperty(["7 of 12 push-ups were not deep enough"]);
  expect(lines).toContainEqual(expect.stringContaining("stays in English"));
});

it("asks again with a Please when the reply is too close, and leaves the word for it out", async () => {
  const { next, asked } = await run(EMPTY, async (text) => (text.startsWith("Please") ? "தயவுசெய்து நேராக நில்லுங்கள்." : (await good(text)).replaceAll("அது", "நீ")));
  expect(asked).toContain("Please stand up straight again.");
  expect(next.texts["Stand up tall."]).toBe("நேராக நில்லுங்கள்.");
});

it("keeps what it has when the service fails", async () => {
  const { next } = await run({ isChecked: false, texts: { "Stand up tall.": "நில்லுங்கள்." } }, () => Promise.reject(new Error("down")));
  expect(next.texts).toEqual({ "Stand up tall.": "நில்லுங்கள்." });
});
