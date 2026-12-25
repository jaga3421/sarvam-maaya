export interface Speech {
  /** An MP3 of the text. Throws UPSTREAM when there is none. */
  speak(input: { text: string; lang: string }): Promise<Uint8Array<ArrayBuffer>>;
}
