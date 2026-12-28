import { FormRequest } from "@/contracts/forms";
import { getFormReadDeps } from "@/server/forms";
import { json, route } from "@/server/http";
import { readForm } from "@/services/forms";

export const maxDuration = 15;

export const POST = route({ name: "/api/v1/forms/read", signedIn: true, body: FormRequest }, async ({ request, actor, body }) =>
  json(await readForm(getFormReadDeps(request), actor, body)));
