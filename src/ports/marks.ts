/** Short words that end by themselves, for everything that runs our code. */
export interface MarkStore {
  /** In the order of the names, null for what is not there. One question, however many names. */
  read(names: string[]): Promise<(string | null)[]>;
  write(name: string, value: string, seconds: number): Promise<void>;
}
