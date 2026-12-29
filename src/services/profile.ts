import type { ConsentRequest, ConsentSaved, ProfileInput, ProfileSaved, ProfileView } from "@/contracts/profile";
import { isAdult, isBirthday } from "@/domain/age";
import { setConsent as applyConsent } from "@/domain/consent";
import type { Ctx } from "@/domain/ctx";
import { DomainError } from "@/domain/errors";
import { rebuildPlan } from "@/domain/plan";
import { localDate } from "@/domain/time";
import type { Injury, Profile } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { homeView, needProfile, profileView } from "./views";

export const getProfile = (deps: Deps, actor: Actor): Promise<ProfileView> =>
  change(deps, actor, (doc) => ({ doc, result: profileView(doc) }));

/** Facts that an older page does not know, so it does not send them. They stay as they were saved. */
const NEWER = ["bornOn", "units", "callAfterMinutes", "handsFree", "tourSeen"] as const satisfies (keyof Profile)[];
const newerFacts = (saved: Profile | null): Partial<Profile> =>
  Object.fromEntries(NEWER.filter((key) => saved?.[key] !== undefined).map((key) => [key, saved![key]]));

/** Where somebody lives has no use, so it is not kept, also when an older page sends it. */
export const saveProfile = (deps: Deps, actor: Actor, { place: _place, ...input }: ProfileInput): Promise<ProfileSaved> =>
  change(deps, actor, (doc, ctx) => {
    const today = localDate(ctx.now, input.timeZone);
    if (input.bornOn !== undefined && !(isBirthday(input.bornOn, today) && isAdult(input.bornOn, today))) {
      throw new DomainError("INVALID_INPUT", { fields: ["bornOn"] });
    }
    const profile: Profile = { ...newerFacts(doc.profile), ...input, injuries: mergeInjuries(doc.profile?.injuries ?? [], input.injuries, ctx) };
    const next = rebuildPlan({ ...doc, profile }, ctx, doc.profile);
    return { doc: next, result: { profile, home: homeView(next, ctx.now) } };
  });

export const tourSeen = (deps: Deps, actor: Actor): Promise<void> =>
  change(deps, actor, (doc) => {
    const profile = needProfile(doc);
    return { doc: profile.tourSeen ? doc : { ...doc, profile: { ...profile, tourSeen: true } }, result: undefined };
  });

/**
 * Gives each injury its old ID back, or a new one. An open injury that the request does not name stays, wherever it was
 * reported: a form opened before the report must not put painful moves back. Only `cleared: true` closes one.
 */
function mergeInjuries(known: Injury[], sent: ProfileInput["injuries"], ctx: Ctx): Injury[] {
  const left = [...known];
  const merged = sent.map((injury): Injury => {
    const index = left.findIndex((old) => old.area === injury.area && old.since === injury.since
      && old.source === injury.source && old.exerciseId === injury.exerciseId);
    const [old] = index < 0 ? [] : left.splice(index, 1);
    return { ...injury, id: old?.id ?? ctx.newId() };
  });
  return [...merged, ...left.filter((old) => !old.cleared)];
}

export const setConsent = (deps: Deps, actor: Actor, input: ConsentRequest): Promise<ConsentSaved> =>
  change(deps, actor, (doc, ctx) => {
    const next = applyConsent(doc, ctx, input);
    return { doc: next, result: { consents: next.consents } };
  });
