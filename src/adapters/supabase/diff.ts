import type { Id, UserDoc } from "@/domain/types";

/** What `commit_user_doc` takes. A part that is absent stays as it is. */
export type Changes = Partial<Omit<UserDoc, "restUntil">> & { restUntil?: string | null; removedDevices?: Id[] };

/** PostgreSQL refuses the NUL character and half an emoji. */
const cleanText = (text: string): string => text.replaceAll("\0", "").toWellFormed();

/** The same data as plain JSON, with only text that the database takes. */
export function clean<T>(value: T): T {
  const go = (part: unknown): unknown => {
    if (typeof part === "string") return cleanText(part);
    if (Array.isArray(part)) return part.map(go);
    if (typeof part !== "object" || part === null) return part;
    return Object.fromEntries(Object.entries(part).map(([key, inside]) => [cleanText(key), go(inside)]));
  };
  return go(JSON.parse(JSON.stringify(value))) as T;
}

/** Whether two values are the same JSON. The order of keys does not count, because the database changes it. */
export function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  return keys.length === Object.keys(right).filter((key) => right[key] !== undefined).length
    && keys.every((key) => right[key] !== undefined && isSame(left[key], right[key]));
}

/** Names the part and never its content. */
const wrong = (part: string) => new Error(`A change that the database cannot save: ${part}`);

/** New items, and items that differ from the one with the same ID. They go in whole. */
function changed<T extends { id: Id }>(before: T[], after: T[]): T[] {
  const known = new Map(before.map((item) => [item.id, item]));
  return after.filter((item) => !isSame(known.get(item.id), item));
}

function goneFrom(before: { id: Id }[], after: { id: Id }[]): Id[] {
  const left = new Set(after.map(({ id }) => id));
  return before.map(({ id }) => id).filter((id) => !left.has(id));
}

/** Only what differs. Our rules never remove history or change a saved set, so either one is a bug and stops the save. */
export function diff(before: UserDoc, after: UserDoc): Changes {
  for (const part of ["schema", "kind", "persona", "createdAt"] as const) if (before[part] !== after[part]) throw wrong(part);
  for (const part of ["workouts", "sets", "mistakes", "calls"] as const) if (goneFrom(before[part], after[part]).length > 0) throw wrong(part);
  const sets = changed(before.sets, after.sets);
  if (sets.some(({ id }) => before.sets.some((set) => set.id === id))) throw wrong("sets");

  const lists = {
    workouts: changed(before.workouts, after.workouts), sets, mistakes: changed(before.mistakes, after.mistakes),
    calls: changed(before.calls, after.calls), devices: changed(before.devices, after.devices),
    removedDevices: goneFrom(before.devices, after.devices),
  };
  return {
    ...(!isSame(before.profile, after.profile) && { profile: after.profile }),
    ...(!isSame(before.consents, after.consents) && { consents: after.consents }),
    ...(before.restUntil !== after.restUntil && { restUntil: after.restUntil ?? null }),
    ...(Object.fromEntries(Object.entries(lists).filter(([, items]) => items.length > 0)) as Partial<typeof lists>),
  };
}
