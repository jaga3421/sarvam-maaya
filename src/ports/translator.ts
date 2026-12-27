export interface Translator {
  /** English into a language of India, such as bn. Lines stay lines. Throws UPSTREAM. */
  translate(text: string, language: string): Promise<string>;
}
