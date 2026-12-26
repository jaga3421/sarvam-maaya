import type { CopiedPage, DocumentKind, DocumentType } from "@/domain/documents";

export type ReadingJob =
  | { state: "reading" }
  | { state: "failed"; reason: "unreadable" | "too_long" }
  | ({ state: "done" } & CopiedPage);

export interface DocumentReader {
  /** Sends the page. Throws UPSTREAM, UNSUPPORTED_MEDIA or TOO_LARGE. */
  start(file: { bytes: Uint8Array<ArrayBuffer>; type: DocumentType }, kind: DocumentKind, language: string): Promise<{ jobId: string }>;
  /** Looks once, without waiting. Throws UPSTREAM. */
  read(jobId: string): Promise<ReadingJob>;
}
