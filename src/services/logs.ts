import { DomainError } from "@/domain/errors";
import { assertDayHasCome, assertWorkoutTransition } from "@/domain/transitions";
import type { Id } from "@/domain/types";
import { type HeardNote, type LogDraft, noteLanguage, type NoteType, OUTPUT_RULES, readNote, vocabularyOf } from "@/domain/voice-note";
import type { Dictate } from "@/ports/dictate";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { needProfile } from "./views";

const DAY_SECONDS = 86_400;
const NOTES_A_DAY = { person: 30, app: 300 };

export type NoteDeps = Deps & { dictate: Dictate; rate: RateStore; countForAddress: () => Promise<unknown> };

/**
 * A spoken note as a draft of the log. Saves nothing: neither the recording nor the words. Checks that the workout can
 * still be logged first, so that a stranger or a closed workout costs nothing.
 */
export async function parseVoiceNote(
  deps: NoteDeps, actor: Actor & { kind: "user" }, { workoutId, audio, type }: { workoutId: Id; audio: Uint8Array<ArrayBuffer>; type: NoteType },
): Promise<{ draft: LogDraft; heard: HeardNote }> {
  const { items, language } = await change(deps, actor, (doc, { now }) => {
    const profile = needProfile(doc);
    const workout = doc.workouts.find((item) => item.id === workoutId);
    if (!workout) throw new DomainError("NOT_FOUND");
    assertWorkoutTransition(workout.state, "done");
    assertDayHasCome(doc, workout, now);
    return { doc, result: { items: workout.items, language: noteLanguage(profile.language) } };
  });
  if (audio.length === 0) throw new DomainError("UNSUPPORTED_MEDIA");
  // One after the other, so that a person who is over the limit does not use up the notes of everybody.
  if ((await deps.rate.hit("note", actor.userId, DAY_SECONDS)) > NOTES_A_DAY.person) throw new DomainError("RATE_LIMITED");
  await deps.countForAddress();
  if ((await deps.rate.hit("notes", "app", DAY_SECONDS)) > NOTES_A_DAY.app) throw new DomainError("RATE_LIMITED");
  const heard = await deps.dictate.listen({ audio, type, language, vocabulary: vocabularyOf(items), rules: OUTPUT_RULES });
  return { draft: readNote(heard, items), heard };
}
