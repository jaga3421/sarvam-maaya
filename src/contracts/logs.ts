import type { HeardNote, LogDraft } from "@/domain/voice-note";

export { NOTE_TYPES } from "@/domain/voice-note";
export type { DraftEntry, DraftSet, LogDraft } from "@/domain/voice-note";

export const NOTE_SECONDS = 30;
/** Below the 4.5 MB at which Vercel stops a request. */
export const NOTE_BYTES = 4_000_000;

/** Only for the test page of the lab: the draft with what it was made from. */
export interface DictateTest { draft: LogDraft; heard: HeardNote }
