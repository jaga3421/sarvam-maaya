import { sarvamDocuments } from "@/adapters/sarvam/documents";
import { fakeDocuments } from "@/adapters/sarvam/fake";
import type { DocumentTest } from "@/contracts/documents";
import { DOCUMENT_KINDS, type DocumentKind } from "@/domain/documents";
import { DomainError, type ErrorCode } from "@/domain/errors";
import { LIMITS } from "@/domain/limits";
import type { Actor } from "@/ports/store";
import { type DocumentDeps, finishReading, startReading } from "@/services/documents";
import { getConfig } from "./config";
import { getDeps, getStores } from "./container";
import { readBody } from "./http";

type User = Actor & { kind: "user" };

/** What these refusals mean on the routes for pages. */
export const DOCUMENT_MESSAGES: Partial<Record<ErrorCode, string>> = {
  UNSUPPORTED_MEDIA: "We cannot open this file.",
  RATE_LIMITED: "You can read more pages tomorrow. You can type it now.",
  UPSTREAM: "We could not read the page. Try again, or type it.",
};

function getDocumentDeps(): DocumentDeps {
  const { sarvamApiKey } = getConfig();
  return { ...getDeps(), rate: getStores().rate, reader: sarvamApiKey === null ? fakeDocuments : sarvamDocuments(sarvamApiKey) };
}

/** The file is in the body as it is, and exists only until it is sent on. */
async function sendPage(request: Request, actor: User, limit: { name: string; most: number }): Promise<{ jobId: string; kind: DocumentKind }> {
  const kind = DOCUMENT_KINDS.find((one) => one === new URL(request.url).searchParams.get("kind"));
  if (!kind) throw new DomainError("INVALID_INPUT", { fields: ["kind"] });
  const type = request.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase() ?? "";
  const bytes = new Uint8Array(await readBody(request, LIMITS.uploadBytes));
  return { ...(await startReading(getDocumentDeps(), actor, { bytes, type, kind }, limit)), kind };
}

const LAB_PAGES_A_DAY = 25;
const LAB_WAIT_MS = 50_000;
const LAB_STEP_MS = 1_000;

/** For the test page only: waits for the answer, and gives what it was made from. */
export async function testPage(request: Request, actor: User): Promise<DocumentTest> {
  const startedAt = performance.now();
  const passed = () => Math.round(performance.now() - startedAt);
  const job = await sendPage(request, actor, { name: "lab-page", most: LAB_PAGES_A_DAY });
  while (passed() < LAB_WAIT_MS) {
    const { reply, copied } = await finishReading(getDocumentDeps(), actor, job);
    if (reply.state !== "reading") return { ms: passed(), reply, copied };
    await new Promise((resolve) => setTimeout(resolve, LAB_STEP_MS));
  }
  return { ms: passed(), reply: null, copied: null };
}
