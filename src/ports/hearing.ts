export interface Hearing {
  /** The words in a short piece of speech, sent as WAV. `language` is a speech code, such as ta-IN. Throws UPSTREAM or UNSUPPORTED_MEDIA. */
  hear(audio: Uint8Array<ArrayBuffer>, keyterms: string[], language: string): Promise<string>;
}
