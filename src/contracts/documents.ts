import { z } from "zod";
import type { CopiedPage, DocumentDraft } from "@/domain/documents";

export { DOCUMENT_KINDS } from "@/domain/documents";
export type { DocumentDraft, DocumentKind, MeasurementsDraft, PlanDraft, PlanMove, Read } from "@/domain/documents";

export const DocumentResultRequest = z.strictObject({ ticket: z.string().min(1).max(1_000) });
export type DocumentResultRequest = z.infer<typeof DocumentResultRequest>;
/** The page is on its way. `waitMs` is how long to wait before asking for the result. */
export interface DocumentSent { ticket: string; waitMs: number }

/** How it stands with a page that was sent. */
export type DocumentReply =
  | { state: "reading"; waitMs: number }
  | { state: "done"; draft: DocumentDraft }
  | { state: "nothing"; problem: "unreadable" | "empty" | "too_long" };

/** Only for the test page of the lab: the answer with what it was made from. */
export interface DocumentTest { ms: number; reply: Exclude<DocumentReply, { state: "reading" }> | null; copied: CopiedPage | null }
