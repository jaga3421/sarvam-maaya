import { AREAS } from "@/domain/safety";
import type { BodyArea, Id, Instant } from "@/domain/types";
import { mayBePerson, REPORTS } from "../person";

// Pain reports that are not urgent and that the server does not have yet, so that the next page can send them. An
// urgent one is never kept as such: see stopped.ts, and send.ts for one without a workout to stop.

/** All that may stay in the browser: never a note or anything that was said. */
export interface KeptReport { owner: string; area: BodyArea; at: Instant; exerciseId?: Id }

/** The server takes nothing that is older. */
const MOST_MS = 48 * 60 * 60 * 1000;

const isReport = (item: Partial<KeptReport> | null): item is KeptReport =>
  !!item && typeof item.owner === "string" && AREAS.includes(item.area as BodyArea) && Date.now() - Date.parse(item.at ?? "") < MOST_MS;

function read(): KeptReport[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(REPORTS) ?? "[]");
    return Array.isArray(kept) ? kept.filter(isReport) : [];
  } catch {
    return [];
  }
}
function write(kept: KeptReport[]): void {
  try {
    if (kept.length > 0) localStorage.setItem(REPORTS, JSON.stringify(kept));
    else localStorage.removeItem(REPORTS);
  } catch { /* then it lasts as long as the page */ }
}

const isSame = (one: KeptReport, other: KeptReport): boolean => one.owner === other.owner && one.at === other.at;

export function keepReport(report: KeptReport): void {
  // A person who has left must not leave this behind for the next one.
  if (mayBePerson(report.owner)) write([...read().filter((item) => !isSame(item, report)), report]);
}
export const dropReport = (report: KeptReport): void => write(read().filter((item) => !isSame(item, report)));

/** What this person left behind. Everything of somebody else, and everything too old, goes. */
export function keptReports(owner: string): KeptReport[] {
  const mine = read().filter((item) => item.owner === owner);
  write(mine);
  return mine;
}
