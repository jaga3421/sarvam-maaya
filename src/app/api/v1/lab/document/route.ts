import { DomainError } from "@/domain/errors";
import { DOCUMENT_MESSAGES, testPage } from "@/server/documents";
import { json, route } from "@/server/http";
import { canOpenLab } from "@/server/session";

export const maxDuration = 60;

/** Reads one page and gives what was copied beside the draft. Only for the test page. */
export const POST = route({ name: "/api/v1/lab/document", signedIn: true, messages: DOCUMENT_MESSAGES }, async ({ request, actor }) => {
  if (!(await canOpenLab(request))) throw new DomainError("NOT_FOUND");
  return json(await testPage(request, actor));
});
