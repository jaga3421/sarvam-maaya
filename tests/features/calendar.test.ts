import { expect, it } from "vitest";
import { addDays } from "@/domain/time";
import { monthShown, weekShown } from "@/features/home/calendar";

const known = (today: string, length: number) => Array.from({ length }, (_, i) => ({ date: addDays(today, i - length + 1), mark: "done" as const }));

it("a week ends today, and the ones before it join without a gap", () => {
  const days = known("2026-12-29", 25);
  expect(weekShown(days, 0)).toMatchObject({ title: "Last 7 days", hasOlder: true });
  const last = weekShown(days, 1);
  expect([last.title, last.cells[0]!.date, last.cells[6]!.date]).toEqual(["16 to 22 December", "2026-12-16", "2026-12-22"]);
  expect(weekShown(known("2026-12-04", 9), 0).title).toBe("Last 7 days");
  expect(weekShown(known("2026-12-11", 20), 1).title).toBe("28 November to 4 December");
  const oldest = weekShown(days, 3);
  expect(oldest.hasOlder).toBe(false);
  expect(oldest.cells.map(({ tile }) => !!tile)).toEqual([false, false, false, true, true, true, true]);
});

it("a month has all its days, and those to come have no tile", () => {
  const { title, cells, hasOlder } = monthShown(known("2026-12-29", 40), 0);
  expect([title, cells.length, cells.filter(({ tile }) => tile).length, hasOlder]).toEqual(["December 2026", 31, 29, true]);
  expect(monthShown(known("2026-12-29", 40), 1)).toMatchObject({ title: "November 2026", hasOlder: false, cells: { length: 30 } });
  expect(monthShown(known("2026-03-31", 60), 1).cells).toHaveLength(28);
  expect(monthShown(known("2026-12-29", 29), 0).hasOlder).toBe(false);
});
