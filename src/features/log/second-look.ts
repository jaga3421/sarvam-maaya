import type { DraftEntry, DraftSet } from "@/contracts/logs";
import type { SecondReading } from "@/contracts/reading";
import { MOST_SETS, type MoveRow, rowOf, type SetRow } from "./rows";

// The careful reading of a note comes some seconds after the first one, when the person may be typing already. So it
// changes no number. It marks what the two read differently and offers the other number.

type Amounts = Pick<DraftSet, "reps" | "holdSeconds" | "weightKg">;
const text = (value: number | null | undefined): string => (value === null || value === undefined ? "" : String(value));

function lookAt(row: MoveRow, first: readonly Amounts[], second: readonly Amounts[]): MoveRow {
  const amountOf = (set: Amounts | undefined) => text(row.isHold ? set?.holdSeconds : set?.reps);
  const sets = [...row.sets];
  for (let i = 0; i < Math.min(MOST_SETS, Math.max(first.length, second.length)); i++) {
    const [one, other] = [first[i], second[i]];
    const now: SetRow = sets[i] ?? { amount: "", weight: sets.at(-1)?.weight ?? "", isCounted: false, from: "plan" };
    if (now.isCounted || now.said) continue;
    const offer = { amount: amountOf(other), weight: text(other?.weightKg) || now.weight };
    if (now.from === "heard" && one && now.amount === amountOf(one)) {
      const isSame = offer.amount === now.amount && offer.weight === now.weight;
      if (!isSame) sets[i] = { ...now, isUnsure: true, ...(offer.amount && { said: offer }) };
    } else if (now.from === "plan" && now.amount === "" && !one && offer.amount) {
      // A set before this one that nobody named stays empty, and an empty set is not saved.
      while (sets.length < i) sets.push({ amount: "", weight: now.weight, isCounted: false, from: "plan" });
      sets[i] = { ...now, said: offer };
    }
  }
  return { ...row, sets, hasWeight: row.hasWeight || sets.some(({ said }) => said !== undefined && said.weight !== "") };
}

/** The rows with a mark on every set that the two readings see differently. The numbers in the boxes stay. */
export function markDoubts(rows: readonly MoveRow[], first: readonly DraftEntry[], { moves }: SecondReading): MoveRow[] {
  const setsOf = (all: readonly { exerciseId: string | null; sets: readonly Amounts[] }[], id: string) =>
    all.filter(({ exerciseId }) => exerciseId === id).flatMap(({ sets }) => sets);
  const ids = new Set([...first, ...moves].flatMap(({ exerciseId }) => exerciseId ?? []));
  const missing = [...ids].filter((id) => !rows.some(({ exerciseId }) => exerciseId === id) && setsOf(moves, id).length > 0);
  return [...rows, ...missing.flatMap((id) => rowOf(id) ?? [])]
    .map((row) => (ids.has(row.exerciseId) ? lookAt(row, setsOf(first, row.exerciseId), setsOf(moves, row.exerciseId)) : row));
}

/** For a typed note, which nobody has read before: every number goes in as a question. */
export const entriesOf = ({ moves }: SecondReading): DraftEntry[] =>
  moves.filter(({ sets }) => sets.length > 0).map(({ exerciseId, said, sets }) => ({ exerciseId, said, check: true, sets: sets.map((set) => ({ ...set, check: true })) }));
