export interface Hearing {
  /** The words in a short piece of English speech, sent as WAV. Throws UPSTREAM or UNSUPPORTED_MEDIA. */
  hear(audio: Uint8Array<ArrayBuffer>, keyterms: string[]): Promise<string>;
}
