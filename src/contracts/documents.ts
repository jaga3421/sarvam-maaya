import type { CopiedPage, DocumentDraft } from "@/domain/documents";

export { DOCUMENT_KINDS } from "@/domain/documents";
export type { DocumentDraft, DocumentKind, MeasurementsDraft, PlanDraft, PlanMove, Read } from "@/domain/documents";

/** How it stands with a page that was sent. */
export type DocumentReply =
  | { state: "reading"; waitMs: number }
  | { state: "done"; draft: DocumentDraft }
  | { state: "nothing"; problem: "unreadable" | "empty" | "too_long" };

/** Only for the test page of the lab: the answer with what it was made from. */
export interface DocumentTest { ms: number; reply: Exclude<DocumentReply, { state: "reading" }> | null; copied: CopiedPage | null }
