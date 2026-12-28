import { json, route } from "@/server/http";
import { getLiveTalkDeps } from "@/server/voice";
import { startLiveTalk } from "@/services/talk-live";

const messages = { CALL_BUSY: "Maaya cannot take a live call right now. You can go on talking here in the chat." };

/** Begins a live talk with Maaya, from the chat. */
export const POST = route({ name: "/api/v1/talk/live", signedIn: true, messages }, async ({ actor }) =>
  json(await startLiveTalk(getLiveTalkDeps(), actor)));
