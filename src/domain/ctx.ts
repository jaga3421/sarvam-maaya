import type { Id, Instant } from './types';

/** The only way a rule learns the time or gets a new ID. */
export interface Ctx { now: Instant; newId: () => Id }
