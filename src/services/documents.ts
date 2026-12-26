import type { DocumentReply } from "@/contracts/documents";
import { type CopiedPage, type DocumentKind, documentLanguage, documentType, readPage } from "@/domain/documents";
import { DomainError } from "@/domain/errors";
import { localDate } from "@/domain/time";
import type { UserDoc } from "@/domain/types";
import type { DocumentReader } from "@/ports/documents";
import type { RateStore } from "@/ports/rate";
import type { Actor } from "@/ports/store";
import { countToday } from "./daily";
import { change, type Deps } from "./deps";

const PAGES_A_DAY = 60;
/** How long the browser waits before it asks again. */
export const WAIT_MS = 2_000;
/** Before there is a profile, for the date of today. */
const FIRST_ZONE = "Asia/Kolkata";

export type DocumentDeps = Deps & { reader: DocumentReader; rate: RateStore; countForAddress: () => Promise<unknown> };
type User = Actor & { kind: "user" };

const look = <T>(deps: Deps, actor: User, at: (doc: UserDoc) => T): Promise<T> => change(deps, actor, (doc) => ({ doc, result: at(doc) }));

/** Checked before the file is even taken in. */
export async function needConsent(deps: Deps, actor: User): Promise<void> {
  if (!(await look(deps, actor, ({ consents }) => consents.documents?.granted))) throw new DomainError("CONSENT_NEEDED");
}

/**
 * Sends one page to be read. Nothing of it is saved. `limit` is how often a day this person may do it. The consent is
 * looked at again, because it can have been taken back while the file came in. Only the test page goes without.
 */
export async function startReading(
  deps: DocumentDeps, actor: User, { bytes, type, kind }: { bytes: Uint8Array<ArrayBuffer>; type: string; kind: DocumentKind },
  limit: { name: string; most: number; isTest?: true },
): Promise<{ jobId: string }> {
  const { language, isAllowed } = await look(deps, actor, ({ profile, consents }) => ({
    language: documentLanguage(profile?.language.code), isAllowed: consents.documents?.granted,
  }));
  if (!isAllowed && !limit.isTest) throw new DomainError("CONSENT_NEEDED");
  const found = documentType(bytes);
  if (!found || found !== type) throw new DomainError("UNSUPPORTED_MEDIA");
  // One after the other, so that a person who is over the limit does not use up the pages of everybody.
  await countToday(deps.rate, limit.name, actor.userId, limit.most);
  await deps.countForAddress();
  await countToday(deps.rate, "pages", "app", PAGES_A_DAY);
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
