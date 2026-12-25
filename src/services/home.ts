import type { HomeView, LiveView, WorkoutView } from "@/contracts/calls";
import type { Id } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { homeView, liveView, workoutView } from "./views";

export const getHome = (deps: Deps, actor: Actor): Promise<HomeView> =>
  change(deps, actor, (doc, ctx) => ({ doc, result: homeView(doc, ctx.now) }));

export const getLive = (deps: Deps, actor: Actor): Promise<LiveView> =>
  change(deps, actor, (doc, ctx) => ({ doc, result: liveView(doc, ctx.now) }));

export const getWorkout = (deps: Deps, actor: Actor, workoutId: Id): Promise<WorkoutView> =>
  change(deps, actor, (doc, ctx) => ({ doc, result: workoutView(doc, workoutId, ctx.now) }));
