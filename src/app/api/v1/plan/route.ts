import { PlanRequest } from "@/contracts/plan";
import { getDeps } from "@/server/container";
import { json, route } from "@/server/http";
import { savePlan } from "@/services/plan";

const name = "/api/v1/plan";

export const PUT = route({ name, signedIn: true, body: PlanRequest }, async ({ actor, body }) =>
  json(await savePlan(getDeps(), actor, body)),
);

/** Goes back to Maaya's plan. */
export const DELETE = route({ name, signedIn: true }, async ({ actor }) => json(await savePlan(getDeps(), actor, null)));
