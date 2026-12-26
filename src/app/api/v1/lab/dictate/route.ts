import type { DictateTest } from "@/contracts/logs";
import { DomainError } from "@/domain/errors";
import { json, route } from "@/server/http";
import { readVoiceNote } from "@/server/notes";
import { canOpenLab } from "@/server/session";

export const maxDuration = 30;

/** The same as /logs/parse, with what the service wrote beside the draft. Only for the test page. */
export const POST = route({ name: "/api/v1/lab/dictate", signedIn: true }, async ({ request, actor }) => {
  if (!(await canOpenLab(request))) throw new DomainError("NOT_FOUND");
  return json((await readVoiceNote(request, actor)) satisfies DictateTest);
});
