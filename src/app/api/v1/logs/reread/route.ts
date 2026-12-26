import { ReadingRequest } from "@/contracts/reading";
import { json, route } from "@/server/http";
import { getLanguageDeps } from "@/server/language";
import { rereadNote } from "@/services/language";

export const maxDuration = 30;

export const POST = route({ name: "/api/v1/logs/reread", signedIn: true, body: ReadingRequest }, async ({ request, actor, body }) =>
  json(await rereadNote(getLanguageDeps(request), actor, body)));
