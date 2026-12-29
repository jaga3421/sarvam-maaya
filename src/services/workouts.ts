import type { WorkoutView } from "@/contracts/calls";
import type { DecisionSaved, LogRequest, LogSaved, SetSaved, StartRequest, TypeRequest } from "@/contracts/workouts";
import { DomainError } from "@/domain/errors";
import { confirmLog as applyLog } from "@/domain/log";
import { currentMistake, recordSet as applySet, removeSet as applyRemoval } from "@/domain/mistakes";
import { changeType as applyType, startWorkout } from "@/domain/plan";
import { applyDecision, type Decision, type Stop } from "@/domain/schedule";
import { addMinutes, sayWhen } from "@/domain/time";
import type { Id, SetResult } from "@/domain/types";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";
import { homeView, needProfile, workoutView } from "./views";

const DAY_MINUTES = 24 * 60;

export const decide = (deps: Deps, actor: Actor, input: { workoutId: Id; decision: Decision | Stop }): Promise<DecisionSaved> =>
  change(deps, actor, (doc, ctx) => {
    const { doc: next, result } = applyDecision(doc, ctx, input);
    const isMoved = input.decision.action === "move" && next.consents.calls?.granted;
    const call = next.calls.find(({ workoutId, kind, state }) => workoutId === result.workoutId && kind === "pre_workout" && state === "scheduled");
    const callsAt = call ? sayWhen(call.dueAt, ctx.now, needProfile(next).timeZone) : null;
    return { doc: next, result: { ...result, ...(isMoved && { callsAt }), home: homeView(next, ctx.now) } };
  }, { mustSave: input.decision.action === "stop" });

export const changeType = (deps: Deps, actor: Actor, input: { workoutId: Id } & TypeRequest): Promise<WorkoutView> =>
  change(deps, actor, (doc, ctx) => {
    const next = applyType(doc, input);
    return { doc: next, result: workoutView(next, input.workoutId, ctx.now) };
  });

export const start = (deps: Deps, actor: Actor, input: { workoutId: Id } & StartRequest): Promise<WorkoutView> =>
  change(deps, actor, (doc, ctx) => {
    const next = startWorkout(doc, ctx, input);
    return { doc: next, result: workoutView(next, input.workoutId, ctx.now) };
  });

/** `workoutId` is the one in the address. The set must name the same one. */
export const recordSet = (deps: Deps, actor: Actor, { workoutId, set }: { workoutId: Id; set: SetResult }): Promise<SetSaved> =>
  change(deps, actor, (doc, ctx) => {
    if (set.workoutId !== workoutId) throw new DomainError("INVALID_INPUT", { fields: ["workoutId"] });
    // Made-up results come from the test page, for a sample person. In a real account they would look like a real form check.
    if (set.source === "simulated" && doc.kind !== "sample") throw new DomainError("INVALID_INPUT", { fields: ["source"] });
    const isKnown = doc.sets.some((other) => other.id === set.id && other.workoutId === workoutId);
    const isRecent = set.endedAt >= addMinutes(ctx.now, -DAY_MINUTES) && set.endedAt <= addMinutes(ctx.now, DAY_MINUTES);
    if (!isKnown && !isRecent) throw new DomainError("INVALID_INPUT", { fields: ["endedAt"] });
    const next = applySet(doc, ctx, set);
    return {
      doc: next,
      result: { mistake: currentMistake(next, [set.exerciseId]) ?? null, workout: workoutView(next, workoutId, ctx.now) },
    };
  });

export const removeSet = (deps: Deps, actor: Actor, input: { workoutId: Id; setId: Id }): Promise<WorkoutView> =>
  change(deps, actor, (doc, ctx) => {
    const next = applyRemoval(doc, input);
    return { doc: next, result: workoutView(next, input.workoutId, ctx.now) };
  });

export const confirmLog = (deps: Deps, actor: Actor, { workoutId, log }: { workoutId: Id; log: LogRequest }): Promise<LogSaved> =>
  change(deps, actor, (doc, ctx) => {
    needProfile(doc);
    const { doc: next, result } = applyLog(doc, ctx, { workoutId, log });
    const { entries, felt, note } = next.workouts.find(({ id }) => id === workoutId)!.log!;
    return { doc: next, result: { ...result, log: { entries, ...(felt && { felt }), ...(note && { note }) }, home: homeView(next, ctx.now) } };
  });
