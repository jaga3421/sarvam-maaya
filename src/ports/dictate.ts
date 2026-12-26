import type { HeardNote, NoteType } from "@/domain/voice-note";

export interface Dictate {
  /** What was said, and one text made from it by the rules. Throws UPSTREAM, UNSUPPORTED_MEDIA or TOO_LARGE. */
  listen(note: { audio: Uint8Array<ArrayBuffer>; type: NoteType; language: string; vocabulary: string[]; rules: string }): Promise<HeardNote>;
}
