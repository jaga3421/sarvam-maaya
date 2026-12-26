import { json, route } from "@/server/http";
import { readVoiceNote } from "@/server/notes";

export const maxDuration = 30;

export const POST = route({ name: "/api/v1/logs/parse", signedIn: true }, async ({ request, actor }) =>
  json((await readVoiceNote(request, actor)).draft));
