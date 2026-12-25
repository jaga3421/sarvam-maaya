import type { ConsentRequest, ConsentSaved, ProfileInput, ProfileSaved, ProfileView } from "@/contracts/profile";
import { setConsent as applyConsent } from "@/domain/consent";
import type { Ctx } from "@/domain/ctx";
import { rebuildPlan } from "@/domain/plan";
import type { Injury, Profile } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { homeView, profileView } from "./views";

export const getProfile = (deps: Deps, actor: Actor): Promise<ProfileView> =>
  change(deps, actor, (doc) => ({ doc, result: profileView(doc) }));

export const saveProfile = (deps: Deps, actor: Actor, input: ProfileInput): Promise<ProfileSaved> =>
  change(deps, actor, (doc, ctx) => {
    const profile: Profile = { ...input, injuries: mergeInjuries(doc.profile?.injuries ?? [], input.injuries, ctx) };
    const next = rebuildPlan({ ...doc, profile }, ctx, doc.profile);
    return { doc: next, result: { profile, home: homeView(next, ctx.now) } };
  });

/**
 * Gives each injury its old ID back, or a new one. An open injury that was reported after setup stays even when
 * the request does not name it: a form opened before the report must not put painful moves back.
 */
function mergeInjuries(known: Injury[], sent: ProfileInput["injuries"], ctx: Ctx): Injury[] {
  const left = [...known];
  const merged = sent.map((injury): Injury => {
    const index = left.findIndex((old) => old.area === injury.area && old.since === injury.since
      && old.source === injury.source && old.exerciseId === injury.exerciseId);
    const [old] = index < 0 ? [] : left.splice(index, 1);
    return { ...injury, id: old?.id ?? ctx.newId() };
  });
  return [...merged, ...left.filter((old) => !old.cleared && old.source !== "setup")];
}

export const setConsent = (deps: Deps, actor: Actor, input: ConsentRequest): Promise<ConsentSaved> =>
  change(deps, actor, (doc, ctx) => {
    const next = applyConsent(doc, ctx, input);
    return { doc: next, result: { consents: next.consents } };
  });
