import type { SessionStarted } from "@/contracts/session";
import type { Id, PersonaId } from "@/domain/types";
import { type Deps, newCtx } from "./deps";

/** Copies a sample person to a new ID, so nobody shares one. The route puts the ID in the session cookie. */
export async function startSession(deps: Deps, persona: PersonaId): Promise<SessionStarted & { userId: Id }> {
  const doc = deps.people(persona, newCtx(deps));
  await deps.store.create(doc);
  return { userId: doc.userId, next: doc.profile ? "/app/home" : "/app/onboarding" };
}
