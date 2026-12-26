import { expect, it } from "vitest";
import type { PlanDraft, PlanMove } from "@/contracts/documents";
import { PlanRequest } from "@/contracts/plan";
import type { BodyArea, Profile } from "@/domain/types";
import { choicesFor, daysOf, readDays, type Row, statesOf, withMove, withTyped } from "@/features/own-plan/rows";
import { injury, profileOf } from "../domain/build";

const healthy = profileOf({ injuries: [], experience: "new", equipment: ["mat", "dumbbells"] });
const hurt = (area: BodyArea): Profile => ({ ...healthy, injuries: [injury(area)] });

const move = (exerciseId: string | null, more: Partial<PlanMove> = {}): PlanMove =>
  ({ exerciseId, said: exerciseId ?? "Skipping", check: false, sets: 3, reps: null, holdSeconds: null, weightKg: null, ...more });
const draft = (...days: PlanMove[][]): PlanDraft => ({ kind: "plan", days: days.map((moves) => ({ label: "", moves })), emptyDays: [], hasMore: false, isCut: false });
const PUSH = move("push_up", { reps: 8 });
const SQUAT = move("squat", { reps: 12 });
const open = (...days: PlanMove[][]) => daysOf(draft(...days), healthy);

it("takes the numbers of the page, and fills what is missing with ours and says so", () => {
  const [day] = open([PUSH, move("plank", { sets: null }), move("curl", { reps: 10, weightKg: 7.5 })]);
  expect(day!.label).toBe("Day 1");
  expect(day!.rows.map(({ sets, amount, weight, suggested }) => [sets, amount, weight, suggested])).toEqual([
    ["3", "8", "", []], ["2", "15", "", ["sets", "amount"]], ["3", "10", "7.5", []],
  ]);
  const { plan, wrong } = readDays([day!], healthy);
  expect(wrong).toEqual([]);
  expect(PlanRequest.parse(plan)).toEqual({ days: [{ items: [
    { exerciseId: "push_up", sets: 3, reps: 8 }, { exerciseId: "plank", sets: 2, holdSeconds: 15 }, { exerciseId: "curl", sets: 3, reps: 10, weightKg: 7.5 },
  ] }] });
});

it("never guesses a move: it is asked for, chosen or left out", () => {
  const [day] = open([PUSH, move(null, { sets: null, reps: 50, check: true })]);
  const unknown = day!.rows[1]!;
  expect(statesOf(day!, healthy)).toEqual([{ is: "in" }, { is: "asked" }]);
  expect(readDays([day!], healthy).wrong).toEqual([{ day: 0, row: 1, part: "move", message: "Choose a move, or leave it out." }]);

  const chosen = withMove(unknown, "squat", healthy);
  expect(chosen).toMatchObject({ sets: "2", amount: "50", suggested: ["sets"], isUnsure: false });
  expect(withMove(unknown, "plank", healthy)).toMatchObject({ amount: "15", suggested: ["sets", "amount"] });
  expect(readDays([{ ...day!, rows: [day!.rows[0]!, chosen] }], healthy).plan.days[0]!.items[1]).toEqual({ exerciseId: "squat", sets: 2, reps: 50 });
  const without = readDays([{ ...day!, rows: [day!.rows[0]!, { ...unknown, isOut: true }] }], healthy);
  expect(without).toEqual({ wrong: [], plan: { days: [{ items: [{ exerciseId: "push_up", sets: 3, reps: 8 }] }] } });
});

it("offers only moves that are allowed and not in the day, and the one the row has", () => {
  const [day] = open([PUSH, SQUAT, move(null)]);
  const ids = (row: number, who = healthy) => choicesFor(day!, day!.rows[row]!, who).map(({ id }) => id);
  expect(ids(2)).not.toEqual(expect.arrayContaining(["push_up"]));
  expect(ids(2)).not.toContain("reverse_lunge");   // a harder move
  expect(ids(2)).toContain("cat_cow");
  expect(ids(2, hurt("wrist"))).not.toContain("cat_cow");
  expect(ids(0)).toContain("push_up");
});

it("crosses out what is not right now but keeps it for later, and leaves out a day with nothing else", () => {
  const who = hurt("wrist");
  const days = open([PUSH, SQUAT], [PUSH]);
  expect(statesOf(days[0]!, who)).toEqual([{ is: "blocked", why: "You told us your wrist hurts" }, { is: "in" }]);
  expect(readDays(days, who).plan.days).toEqual([{ items: [{ exerciseId: "push_up", sets: 3, reps: 8 }, { exerciseId: "squat", sets: 3, reps: 12 }] }]);
  expect(readDays(days, healthy).plan.days).toHaveLength(2);
});

it("is never stopped by the numbers of a move that is crossed out, because it has no boxes to correct them", () => {
  const [day] = open([{ ...PUSH, reps: 200 }, SQUAT, { ...SQUAT, reps: 5 }]);
  const [push, squat, again] = day!.rows as [Row, Row, Row];
  const saved = (rows: Row[]) => readDays([{ ...day!, rows }], hurt("wrist"));
  const items = [{ exerciseId: "squat", sets: 3, reps: 12 }];
  expect(saved([push, squat])).toEqual({ wrong: [], plan: { days: [{ items }] } });
  // The second squat got a wrong number while the first one was left out. Then the first one is put back.
  const typed = withTyped(again, "amount", "51");
  expect(saved([{ ...squat, isOut: true }, typed]).wrong).toHaveLength(1);
  expect(saved([squat, typed])).toEqual({ wrong: [], plan: { days: [{ items }] } });
});

it("has a move once a day, and the second one takes the place of a first that is left out", () => {
  const [day] = open([SQUAT, { ...SQUAT, reps: 5 }]);
  expect(statesOf(day!, healthy)).toEqual([{ is: "in" }, { is: "blocked", why: "This day has it already" }]);
  expect(readDays([day!], healthy).plan.days[0]!.items).toEqual([{ exerciseId: "squat", sets: 3, reps: 12 }]);
  const swapped = { ...day!, rows: [{ ...day!.rows[0]!, isOut: true }, day!.rows[1]!] };
  expect(readDays([swapped], healthy).plan.days[0]!.items).toEqual([{ exerciseId: "squat", sets: 3, reps: 5 }]);
});

it.each([
  ["squat", "sets", "0", "Enter 1 to 5 sets."], ["squat", "sets", "6", "Enter 1 to 5 sets."], ["squat", "sets", "", "Enter 1 to 5 sets."],
  ["squat", "amount", "51", "Enter 1 to 50 reps."], ["squat", "amount", "7.5", "Enter 1 to 50 reps."], ["squat", "amount", "ten", "Enter 1 to 50 reps."],
  ["plank", "amount", "4", "Enter 5 to 180 seconds."], ["plank", "amount", "181", "Enter 5 to 180 seconds."],
  ["curl", "weight", "0", "Enter 0.5 to 200 kg, such as 7.5, or leave it empty."], ["curl", "weight", "2.25", "Enter 0.5 to 200 kg, such as 7.5, or leave it empty."],
] as const)("refuses for %s as %s: “%s”", (id, part, value, message) => {
  const [day] = open([move(id)]);
  const rows = [withTyped(day!.rows[0]!, part, value)];
  expect(readDays([{ ...day!, rows }], healthy).wrong).toEqual([{ day: 0, row: 0, part, message }]);
});

it("takes a comma and an empty weight, and typing answers the doubt", () => {
  const [day] = open([move("curl", { check: true, weightKg: 5 })]);
  const row = day!.rows[0]!;
  expect(row).toMatchObject({ isUnsure: true, suggested: ["amount"] });
  const typed = withTyped(withTyped(row, "weight", "7,5"), "amount", "9");
  expect(typed).toMatchObject({ isUnsure: false, suggested: [] });
  const itemOf = (one: typeof row) => readDays([{ ...day!, rows: [one] }], healthy).plan.days[0]!.items[0];
  expect(itemOf(typed)).toEqual({ exerciseId: "curl", sets: 3, reps: 9, weightKg: 7.5 });
  expect(itemOf(withTyped(typed, "weight", " "))).toEqual({ exerciseId: "curl", sets: 3, reps: 9 });
});
