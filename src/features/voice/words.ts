import type { FormFields } from "@/domain/form-fields";
import type { SpokenNews } from "./spoken-form";

const NAMES: Record<keyof FormFields, string> = {
  displayName: "name", bornOn: "date of birth", place: "place",
  heightCm: "height", weightKg: "weight", waistCm: "waist", units: "units",
  language: "language", experience: "experience", equipment: "equipment", loadKg: "weight of your equipment",
  goals: "goals", food: "food", hurts: "what hurts",
  workoutTime: "workout time", callTime: "call before", callAfterMinutes: "call after", restDays: "rest days",
  handsFree: "hands-free help", hasPlan: "your own plan",
};

/** "Filled in: name, date of birth." The units alone are no field that somebody looks for. */
export function filledText(fields: FormFields): string {
  const keys = (Object.keys(fields) as (keyof FormFields)[]).filter((key, _, all) => key !== "units" || all.length === 1);
  return `Filled in: ${keys.map((key) => NAMES[key]).join(", ")}.`;
}

export type Ending = "refused" | "noMicrophone" | "noListening" | "broken" | "quiet" | "long" | "hidden" | "today" | "service" | "urgent";

export const ENDINGS: Record<Ending, string> = {
  refused: "Microphone is off. You can type it.",
  noMicrophone: "We found no microphone. You can type it.",
  noListening: "This browser cannot listen. You can type it.",
  broken: "The microphone stopped. Tap to talk again, or type it.",
  quiet: "It was quiet, so the microphone is off. Tap to talk again.",
  long: "The microphone is off after five minutes. Tap to go on.",
  hidden: "The microphone is off, because you left the page. Tap to talk again.",
  today: "Voice is not available right now. You can type it.",
  service: "Voice is not available right now. You can type it.",
  /** The advice about pain has the screen. */
  urgent: "",
};

/**
 * What to say about a piece of speech. Null when something else says it. `isOff`: the microphone is off already, and `why`
 * when that was not a tap. The last words arrive after that, and must not hide the reason.
 */
export function newsText(news: SpokenNews, { hasKept = false, isOff = false, why }: { hasKept?: boolean; isOff?: boolean; why?: Ending } = {}): string | null {
  const reason = why && ENDINGS[why];
  const next = reason || (isOff ? "Tap to talk again, or type it." : "Say it again, or type it.");
  switch (news.kind) {
    case "fields": {
      const filled = Object.keys(news.fields).length > 0 && filledText(news.fields);
      return [filled, hasKept && "I kept what you typed.", reason].filter(Boolean).join(" ") || null;
    }
    case "nothing":
    case "unclear": return `I did not get that. ${next}`;
    case "missed": return `That did not get through. ${next}`;
    default: return null;
  }
}

/** Why the microphone did not open, or went away. */
export function endingOf(error: unknown): Ending {
  if (error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name)) return "refused";
  if (error instanceof DOMException && error.name === "NotFoundError") return "noMicrophone";
  if (error instanceof Error && error.message === "no worklet") return "noListening";
  return error instanceof TypeError ? "noListening" : "broken";
}
