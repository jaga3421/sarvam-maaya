import type { Command } from "@/domain/commands";

export { PIECE_BYTES } from "@/domain/commands";
export type { Command } from "@/domain/commands";

/** Null when it was no command. The words themselves are never sent back. */
export interface CommandHeard { command: Command | null }
