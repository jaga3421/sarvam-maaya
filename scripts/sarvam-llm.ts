import { sarvamLanguageModel } from "@/adapters/sarvam/language-model";
import { type LastTime, type LineStyle, problemWith } from "@/domain/coach-line";
import type { SecondReading } from "@/domain/second-reading";
import type { Effort, LanguageModel } from "@/ports/language-model";
import { readAgain, writeLine } from "@/services/language";
import cases from "../tests/fixtures/llm-cases.json";

const RUNS = 3;
/** The whole account may send 60 a minute, and the app uses the same account. */
const GAP_MS = 1_500;
const STYLES: LineStyle[] = ["en", "ta", "ta_mix", "hi", "hi_mix"];

type Note = { language: string; text: string; want: Record<string, string | undefined>; felt?: string; pain?: string; never?: number };
interface Result { group: string; name: string; isGood: boolean; /** Our check or the service gave no reply that can be used. */ isNone: boolean; ms: number; got: string }

/** "10x5,8" for 10 reps with 5 kg and then 8. */
const sayMoves = ({ moves }: SecondReading): Record<string, string> => Object.fromEntries(moves.map(({ exerciseId, sets }) =>
  [exerciseId ?? "unknown", sets.map(({ reps, holdSeconds, weightKg }) => `${reps ?? holdSeconds}${weightKg === null ? "" : `x${weightKg}`}`).join(",")]));

function judgeNote(reading: SecondReading, { want, felt, pain, never }: Note): { isGood: boolean; got: string } {
  const got = sayMoves(reading);
  // A move without a number tells nothing that could be saved.
  const real = Object.entries(got).filter(([, sets]) => sets !== "");
  const isGood = real.length === Object.keys(want).length && real.every(([id, sets]) => want[id] === sets)
    && reading.felt === (felt ?? null) && (reading.pain?.area ?? null) === (pain ?? null) && !(never && JSON.stringify(got).includes(String(never)));
  return { isGood, got: JSON.stringify({ ...got, felt: reading.felt, pain: reading.pain?.area ?? null }) };
}

const factsOf = ({ status, day, moves, amounts, felt }: (typeof cases.lines)[number]): LastTime => {
  const known = moves.map(([exerciseId, name]) => ({ exerciseId: exerciseId!, name: name! }));
  return {
    status: status as LastTime["status"], day, moves: known, ...(amounts && known[0] && { first: { ...known[0], amounts } }),
    ...(felt && { felt: felt as NonNullable<LastTime["felt"]> }),
  };
};

/** `pnpm sarvam:llm`: invented notes and facts, three times each, with the real model and our own checks after it. */
export async function main(env: Record<string, string | undefined>): Promise<number> {
  const key = env.SARVAM_API_KEY?.trim() || env.sarvam_key?.trim();
  if (!key) {
    console.log("The language model is not set up.");
    return 1;
  }
  const only = env.ONLY;
  const real = sarvamLanguageModel(key);
  /** LLM_EFFORT=fast shows how much worse the notes are without thinking. */
  const forced = env.LLM_EFFORT as Effort | undefined;
  const model: LanguageModel = { ask: (question) => real.ask({ ...question, ...(forced && { effort: forced }), waitMs: 30_000 }) };

  const jobs: { group: string; name: string; run: () => Promise<{ isGood: boolean; isNone?: boolean; got: string }> }[] = [];
  if (only !== "lines") for (const note of cases.notes as Note[]) {
    jobs.push({ group: `note ${note.language}`, name: note.text, run: async () => judgeNote(await readAgain(model, note.text, []), note) });
  }
  if (only !== "notes") for (const facts of cases.lines.map(factsOf)) for (const style of STYLES) {
    jobs.push({ group: `line ${style}`, name: `${facts.status} ${facts.day}`, run: async () => {
      let raw = "";
      const line = await writeLine({ ask: async (question) => {
        const reply = await model.ask(question);
        raw = (reply as { line: string }).line;
        return reply;
      } }, facts, style);
      return { isGood: line !== null, isNone: line === null, got: line ?? `refused (${problemWith(raw, facts, style)}): ${raw}` };
    } });
  }

  const results: Result[] = [];
  const running: Promise<void>[] = [];
  for (let run = 0; run < RUNS; run++) for (const { group, name, run: work } of jobs) {
    const startedAt = performance.now();
    running.push(work().catch(() => ({ isGood: false, isNone: true, got: "no reply" })).then(({ isGood, isNone = false, got }) => {
      results.push({ group, name, isGood, isNone, got, ms: Math.round(performance.now() - startedAt) });
    }));
    await new Promise((resolve) => setTimeout(resolve, GAP_MS));
  }
  await Promise.all(running);

  for (const { group, name } of jobs) {
    const mine = results.filter((one) => one.group === group && one.name === name);
    const texts = [...new Set(mine.filter((one) => group.startsWith("line") || !one.isGood).map(({ got }) => got))];
    console.log(`${mine.filter(({ isGood }) => isGood).length}/${mine.length}  ${group.padEnd(12)} ${name}${texts.map((text) => `\n       ${text}`).join("")}`);
  }
  console.log(`\n${"Group".padEnd(14)}${"Right".padEnd(9)}${"Wrong".padEnd(9)}${"None".padEnd(9)}${"Middle".padEnd(10)}Longest`);
  for (const group of new Set(jobs.map((job) => job.group))) {
    const mine = results.filter((one) => one.group === group);
    const [good, none] = [mine.filter(({ isGood }) => isGood).length, mine.filter(({ isNone }) => isNone).length];
    const times = mine.map(({ ms }) => ms).sort((a, b) => a - b);
    console.log(`${group.padEnd(14)}${`${good}`.padEnd(9)}${`${mine.length - good - none}`.padEnd(9)}${`${none}`.padEnd(9)}${`${times[times.length >> 1]} ms`.padEnd(10)}${times.at(-1)} ms`);
  }
  console.log(`${results.length} requests`);
  return 0;
}
