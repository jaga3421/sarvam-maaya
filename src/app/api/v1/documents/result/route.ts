import { DocumentResultRequest } from "@/contracts/documents";
import { DOCUMENT_MESSAGES, documentResult } from "@/server/documents";
import { json, route } from "@/server/http";

export const maxDuration = 30;

/** A POST, so that the ticket is never in an address or a log. */
export const POST = route(
  { name: "/api/v1/documents/result", signedIn: true, body: DocumentResultRequest, messages: DOCUMENT_MESSAGES },
  async ({ request, actor, body }) => json(await documentResult(request, actor, body.ticket)),
);
