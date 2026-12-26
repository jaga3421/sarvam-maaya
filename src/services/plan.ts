import type { PlanRequest, PlanSaved } from "@/contracts/plan";
import { setOwnPlan } from "@/domain/plan";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { homeView } from "./views";

/** Uses the person's own plan from now on, or Maaya's again with null. */
export const savePlan = (deps: Deps, actor: Actor, plan: PlanRequest | null): Promise<PlanSaved> =>
  change(deps, actor, (doc, ctx) => {
    const next = setOwnPlan(doc, ctx, plan && plan.days);
    return { doc: next, result: { home: homeView(next, ctx.now) } };
  });
