import type { DocumentReply } from "@/contracts/documents";
import { type CopiedPage, type DocumentKind, documentLanguage, documentType, readPage } from "@/domain/documents";
import { DomainError } from "@/domain/errors";
import { localDate } from "@/domain/time";
import type { UserDoc } from "@/domain/types";
import type { DocumentReader } from "@/ports/documents";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { change, type Deps } from "./deps";

const DAY_SECONDS = 86_400;
const PAGES_A_DAY = 60;
const WAIT_MS = 2_000;
/** Before there is a profile, for the date of today. */
const FIRST_ZONE = "Asia/Kolkata";

export type DocumentDeps = Deps & { reader: DocumentReader; rate: RateStore };
type User = Actor & { kind: "user" };

const look = <T>(deps: Deps, actor: User, at: (doc: UserDoc) => T): Promise<T> => change(deps, actor, (doc) => ({ doc, result: at(doc) }));

/** Sends one page to be read. Nothing of it is saved. `limit` is how often a day this person may do it. */
export async function startReading(
  deps: DocumentDeps, actor: User, { bytes, type, kind }: { bytes: Uint8Array<ArrayBuffer>; type: string; kind: DocumentKind },
  limit: { name: string; most: number },
): Promise<{ jobId: string }> {
  const language = await look(deps, actor, ({ profile }) => documentLanguage(profile?.language.code));
  const found = documentType(bytes);
  if (!found || found !== type) throw new DomainError("UNSUPPORTED_MEDIA");
  // One after the other, so that a person who is over the limit does not use up the pages of everybody.
  if ((await deps.rate.hit(limit.name, actor.userId, DAY_SECONDS)) > limit.most) throw new DomainError("RATE_LIMITED");
  if ((await deps.rate.hit("pages", "app", DAY_SECONDS)) > PAGES_A_DAY) throw new DomainError("RATE_LIMITED");
  return deps.reader.start({ bytes, type: found }, kind, language);
}

/** Looks once whether the page is read, and checks what was copied from it. */
export async function finishReading(
  deps: DocumentDeps, actor: User, { jobId, kind }: { jobId: string; kind: DocumentKind },
): Promise<{ reply: DocumentReply; copied: CopiedPage | null }> {
  const job = await deps.reader.read(jobId);
  if (job.state === "reading") return { reply: { state: "reading", waitMs: WAIT_MS }, copied: null };
  if (job.state === "failed") return { reply: { state: "nothing", problem: job.reason }, copied: null };
  const known = await look(deps, actor, ({ profile }) => ({
    today: localDate(deps.clock(), profile?.timeZone ?? FIRST_ZONE), last: profile?.measurements.at(-1) ?? null,
  }));
  const copied = { result: job.result, annotations: job.annotations };
  const draft = readPage(kind, copied, known);
  return { reply: draft ? { state: "done", draft } : { state: "nothing", problem: "empty" }, copied };
}
