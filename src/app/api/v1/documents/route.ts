import { DOCUMENT_MESSAGES, sendDocument } from "@/server/documents";
import { json, route } from "@/server/http";

export const maxDuration = 30;

/** Takes one page to be read. The file is the body, and is not kept. */
export const POST = route({ name: "/api/v1/documents", signedIn: true, messages: DOCUMENT_MESSAGES }, async ({ request, actor }) =>
  json(await sendDocument(request, actor), 202));
