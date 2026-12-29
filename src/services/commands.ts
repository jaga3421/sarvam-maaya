import { type Command, commandIn, isLong, isPiece, listeningFor } from "@/domain/commands";
import { DomainError } from "@/domain/errors";
import { assertDayHasCome, assertWorkoutTransition } from "@/domain/transitions";
import type { Id } from "@/domain/types";
import type { Hearing } from "@/ports/hearing";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { countToday } from "./daily";
import { change, type Deps } from "./deps";
import { hearsPain, type PainSenseDeps } from "./pain-sense";

/** A workout needs about 40. The rest is for a noisy room, where other sounds are sent too. [TUNE] */
const PIECES_A_DAY = { person: 200, app: 1_500 };

export type CommandDeps = Deps & { hearing: Hearing; painSense: PainSenseDeps["painSense"]; rate: RateStore; countForAddress: () => Promise<unknown> };

/** The command in a piece of speech, or null. Saves nothing, and the words go nowhere. */
export async function hearCommand(
  deps: CommandDeps, actor: Actor & { kind: "user" }, { workoutId, audio }: { workoutId: Id; audio: Uint8Array<ArrayBuffer> },
): Promise<{ command: Command | null }> {
  const { language, terms } = await change(deps, actor, (doc, { now }) => {
    const workout = doc.workouts.find((item) => item.id === workoutId);
    if (!workout) throw new DomainError("NOT_FOUND");
    assertWorkoutTransition(workout.state, "done");
    assertDayHasCome(doc, workout, now);
    return { doc, result: listeningFor(doc.profile?.language.code ?? "en") };
  });
  if (!isPiece(audio)) throw new DomainError("UNSUPPORTED_MEDIA");
  // The person comes first, so that one of them cannot use up a shared address.
  await countToday(deps.rate, "command", actor.userId, PIECES_A_DAY.person);
  await deps.countForAddress();
  await countToday(deps.rate, "commands", "app", PIECES_A_DAY.app);
  const said = await deps.hearing.hear(audio, terms, language);
  const command = commandIn(said);
  if (command && (!isLong(audio) || command === "hurts" || command === "stop")) return { command };
  return { command: !command && (await hearsPain(deps, actor, said)) ? "hurts" : null };
}
