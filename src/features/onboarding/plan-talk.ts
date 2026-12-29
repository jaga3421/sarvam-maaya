import type { ProfileInput } from "@/contracts/profile";
import type { FormFields } from "@/domain/form-fields";
import type { Instant, Profile } from "@/domain/types";
import { draftOf, type Part, withAgain } from "../settings/edit";
import { sayPart } from "../settings/words";
import { applyFields } from "./draft";

/** What a talk about the plan can change. The rest of what somebody says is no wish for the plan. */
const WISHES = ["experience", "equipment", "loadKg", "goals", "food", "hurts", "workoutTime", "callTime", "restDays", "callAfterMinutes"] as const satisfies (keyof FormFields)[];
const PARTS: Part[] = ["times", "equipment", "goals", "experience", "food"];

/** The newest words, in pieces that the server takes, oldest first. */
export function piecesOf(said: string[], most: number, pieces = 3): string[] {
  const all: string[] = [];
  for (const line of said) {
    const text = line.slice(0, most);
    const last = all.at(-1);
    if (last !== undefined && last.length + text.length + 1 <= most) all[all.length - 1] = `${last} ${text}`;
    else all.push(text);
  }
  return all.slice(-pieces);
}

export interface PlanChange { profile: ProfileInput; /** What will be different, in one line for each fact. */ lines: string[] }

/** The profile with what was asked for in a talk, or null when nothing changes. Nothing is saved: the person says yes first. */
export function changeOf(profile: Profile, told: FormFields[], now: Instant): PlanChange | null {
  // The call moves with a new workout time, as in the setup.
  const start = { ...draftOf(profile), callChosen: false };
  let draft = start;
  for (const fields of told) draft = { ...draft, ...applyFields(draft, Object.fromEntries(WISHES.flatMap((name) => (fields[name] === undefined ? [] : [[name, fields[name]]])))) };
  const next = withAgain(profile, [start], draft, now);
  const shown = { ...profile, ...next } as Profile;
  const lines = PARTS.flatMap((part) => sayPart(part, shown).filter((line) => !sayPart(part, profile).includes(line)));
  const hurts = next.injuries.length > profile.injuries.length ? ["Safer moves for what hurts"] : [];
  return lines.length + hurts.length > 0 ? { profile: next, lines: [...lines, ...hurts] } : null;
}
