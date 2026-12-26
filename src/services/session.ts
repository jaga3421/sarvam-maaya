import type { SessionStarted } from "@/contracts/session";
import { DomainError } from "@/domain/errors";
import type { Id, PersonaId, UserDoc } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { type Deps, newCtx } from "./deps";

const placeOf = ({ profile }: UserDoc): SessionStarted["next"] => (profile ? "/app/home" : "/app/onboarding");

/** Copies a sample person to a new ID, so nobody shares one. The route puts the ID in the session cookie. */
export async function startSession(deps: Deps, persona: PersonaId): Promise<SessionStarted & { userId: Id }> {
  const doc = deps.people(persona, newCtx(deps));
  await deps.store.create(doc);
  return { userId: doc.userId, next: placeOf(doc) };
}

/**
 * The document of somebody who has signed in. The first visit makes it, and a later one changes nothing. `beforeNew` can
 * refuse a new one.
 */
export async function openPerson(
  deps: Deps, actor: Actor & { kind: "user" }, as: { kind: "real" } | { kind: "sample"; persona: PersonaId }, beforeNew: () => Promise<void>,
): Promise<SessionStarted & { isNew: boolean }> {
  const known = await deps.store.read(actor);
  if (known) return { next: placeOf(known), isNew: false };
  await beforeNew();
  const { persona: _, ...empty } = deps.people("fresh_start", newCtx(deps));
  const made: UserDoc = as.kind === "real" ? { ...empty, kind: "real" } : deps.people(as.persona, newCtx(deps));
  const doc = { ...made, userId: actor.userId };
  try {
    await deps.store.create(doc);
  } catch (error) {
    // Two requests at once, such as a double tap. The first one made it.
    const other = error instanceof DomainError && error.code === "CONFLICT" ? await deps.store.read(actor) : null;
    if (!other) throw error;
    return { next: placeOf(other), isNew: false };
  }
  return { next: placeOf(doc), isNew: true };
}

/** Only who started fresh has something of their own to keep. A sample person's days are made up, and must never look real. */
export async function mayKeep(deps: Deps, actor: Actor & { kind: "user" }): Promise<boolean> {
  return (await deps.store.read(actor))?.kind === "fresh";
}
