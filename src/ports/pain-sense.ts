export interface PainSense {
  /** How likely it is that the note describes pain or an injury, from 0 to 1. Throws UPSTREAM without an answer in time. */
  likely(note: string): Promise<number>;
}
