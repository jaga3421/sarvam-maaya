/** How likely each is, from 0 to 1. */
export interface Signs {
  /** Pain, an injury or feeling unwell. */
  pain: number;
  /** Nearly fainting, falling or losing consciousness, or trouble with the heart or breathing. */
  faint: number;
}
export interface PainSense {
  /** What the note may describe. Throws UPSTREAM without an answer in time. */
  signsIn(note: string): Promise<Signs>;
}
