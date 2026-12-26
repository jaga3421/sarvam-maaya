import type { PainRequest, PainSaved } from "@/contracts/workouts";
import { reportPain } from "@/domain/safety";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { homeView } from "./views";

export const report = (deps: Deps, actor: Actor, input: PainRequest): Promise<PainSaved> =>
  change(deps, actor, (doc, ctx) => {
    const { doc: next, result } = reportPain(doc, ctx, input);
    return { doc: next, result: { ...result, home: homeView(next, ctx.now) } };
  }, { mustSave: true });
