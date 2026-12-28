import { json, route } from "@/server/http";
import { readTalk } from "@/server/talk";

export const maxDuration = 30;

export const POST = route({ name: "/api/v1/talk/hear", signedIn: true }, async ({ request, actor }) =>
  json(await readTalk(request, actor)));
