import { TalkRequest } from "@/contracts/talk";
import { json, route } from "@/server/http";
import { getTalkDeps } from "@/server/talk";
import { talk } from "@/services/talk";

export const maxDuration = 30;

export const POST = route({ name: "/api/v1/talk", signedIn: true, body: TalkRequest }, async ({ request, actor, body }) =>
  json(await talk(getTalkDeps(request), actor, body)));
