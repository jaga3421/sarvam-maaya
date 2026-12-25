/** Counts tries in a fixed window that starts at the first one. */
export interface RateStore {
  /** Adds one and returns the count so far, this one included. `who` must not identify a person: pass a hash of an address. */
  hit(name: string, who: string, windowSeconds: number): Promise<number>;
  /** Takes one back, for a try that turned out not to count. */
  undo(name: string, who: string): Promise<void>;
  /** The count so far, without adding to it. */
  count(name: string, who: string): Promise<number>;
}
