import type { Ctx } from "@/domain/ctx";
import { DomainError } from "@/domain/errors";
import type { Id, Instant, PersonaId, UserDoc } from "@/domain/types";
import { makeRoom } from "@/domain/shorten";
import { normalise } from "@/domain/upkeep";
import type { PushSender } from "@/ports/push";
import type { Actor, UserStore } from "@/ports/store";

export interface Deps {
  store: UserStore;
  clock: () => Instant;
  ids: () => Id;
  /** Builds a private copy of a sample person. */
  people: (id: PersonaId, ctx: Ctx) => UserDoc;
  push: PushSender;
  /** Lets the Android app decline this one call. Without it a ring goes out as a plain notification. */
  callTicket?: (userId: Id, callId: Id) => string;
  /** Our own address, for links that open from outside the app. */
  appOrigin: string;
  /** Whether a timer rings the calls at their time. Then an unanswered call gets a second try. */
  hasTimer?: boolean;
}

export const newCtx = (deps: Deps): Ctx => ({ now: deps.clock(), newId: deps.ids });

/**
 * Brings the document up to date, applies one rule and saves the result. Without a change nothing is saved, so
 * this also serves reads. A session whose person is gone counts as signed out. `mustSave` is for what may never be
 * refused for want of room, such as a pain report. `before` is the document as it was saved.
 */
export async function change<T>(
  deps: Deps, actor: Actor, rule: (doc: UserDoc, ctx: Ctx, before: UserDoc) => { doc: UserDoc; result: T },
  { mustSave = false }: { mustSave?: boolean } = {},
): Promise<T> {
  let found = false;
  try {
    return await deps.store.update(actor, (doc) => {
      found = true;
      const ctx = newCtx(deps);
      const current = normalise(doc, ctx, { retry: !!deps.hasTimer });
      const { doc: next, result } = rule(current, ctx, doc);
      // What the clock alone changed is always saved too, or an app that is only read could stop working.
      const saved = next === current && current !== doc ? makeRoom(current, doc, ctx.now, true) : makeRoom(next, current, ctx.now, mustSave);
      return { doc: saved, result };
    });
  } catch (error) {
    if (!found && actor.kind === "user" && error instanceof DomainError && error.code === "NOT_FOUND") {
      throw new DomainError("NOT_SIGNED_IN");
    }
    throw error;
  }
}
