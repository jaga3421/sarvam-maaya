import { DomainError } from "@/domain/errors";
import { normalise } from "@/domain/upkeep";
import type { Actor } from "@/ports/store";
import { type Deps, newCtx } from "./deps";

/**
 * Removes everything about the person. Their other sessions then count as signed out, because each request looks for
 * the document. Not during a call, whose coach would go on speaking from facts that are gone.
 */
export async function deleteMe(deps: Deps, actor: Actor & { kind: "user" }): Promise<void> {
  const doc = await deps.store.read(actor);
  if (!doc) throw new DomainError("NOT_SIGNED_IN");
  // A call that was cut off long ago must not stand in the way. Nothing is saved, so trouble with saving cannot either.
  const { calls } = normalise(doc, newCtx(deps), { retry: false });
  if (calls.some(({ state }) => state === "in_call")) throw new DomainError("CALL_BUSY");
  await deps.store.erase(actor);
}
