import { type StepsReply, StepsRequest } from "@/contracts/steps";
import { json, route } from "@/server/http";
import { getStepsDeps } from "@/server/steps";
import { stepsInOwnLanguage } from "@/services/steps";

export const maxDuration = 30;

/** The steps of one move in the language of the person, translated by Sarvam. */
export const POST = route({ name: "/api/v1/workouts/{id}/steps", signedIn: true, body: StepsRequest }, async ({ request, actor, params, body }) =>
  json((await stepsInOwnLanguage(getStepsDeps(request), actor, { workoutId: String(params.id), exerciseId: body.exerciseId })) satisfies StepsReply));
