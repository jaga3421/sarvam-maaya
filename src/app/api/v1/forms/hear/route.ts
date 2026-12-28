import { readPiece } from "@/server/forms";
import { json, route } from "@/server/http";

export const maxDuration = 10;

export const POST = route({ name: "/api/v1/forms/hear", signedIn: true }, async ({ request, actor }) =>
  json(await readPiece(request, actor)));
