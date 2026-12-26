import { sarvamPainSense } from "@/adapters/sarvam/pain-sense";
import { painWords } from "@/domain/pain-words";
import type { Signs } from "@/ports/pain-sense";
import { isLikely } from "@/services/pain-sense";
import notes from "../tests/fixtures/pain-notes.json";

const AT_ONCE = 4;

/** `pnpm sarvam:notes`: 40 invented notes, once through the word list and once through Prism. Forty real requests. */
export async function main(env: Record<string, string | undefined>): Promise<number> {
  const key = env.SARVAM_API_KEY?.trim() || env.sarvam_key?.trim();
  if (!key) {
    console.log("Prism is not set up.");
    return 1;
  }
  const sense = sarvamPainSense(key);
  const results: { text: string; hurts: boolean; inList: boolean; signs: Signs | null; ms: number }[] = [];
  const waiting = [...notes];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let note = waiting.shift(); note; note = waiting.shift()) {
      const startedAt = performance.now();
      const signs = await sense.signsIn(note.text).catch(() => null);
      results.push({ ...note, inList: painWords(note.text) !== null, signs, ms: Math.round(performance.now() - startedAt) });
    }
  }));
  results.sort((a, b) => Number(b.hurts) - Number(a.hurts) || (b.signs?.pain ?? -1) - (a.signs?.pain ?? -1));
  for (const { text, hurts, inList, signs, ms } of results) {
    console.log(`${hurts ? "pain" : "fine"}  list ${inList ? "yes" : "no "}  pain ${signs?.pain.toFixed(2) ?? "none"}  faint ${signs?.faint.toFixed(2) ?? "none"}  ${String(ms).padStart(5)} ms  ${text}`);
  }
  const isAsked = (one: (typeof results)[number]) => one.inList || one.signs === null || isLikely(one.signs);
  const [pain, fine] = [results.filter((one) => one.hurts), results.filter((one) => !one.hurts)];
  const times = results.map(({ ms }) => ms).sort((a, b) => a - b);
  console.log(`Pain found: list ${pain.filter((one) => one.inList).length}, together ${pain.filter(isAsked).length} of ${pain.length}`);
  console.log(`False alarms: list ${fine.filter((one) => one.inList).length}, together ${fine.filter(isAsked).length} of ${fine.length}`);
  console.log(`No answer: ${results.filter((one) => one.signs === null).length}. Middle time ${times[20]} ms, longest ${times.at(-1)} ms`);
  return 0;
}
