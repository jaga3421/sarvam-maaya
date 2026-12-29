import type { Equipment, PlannedMove } from '@/domain/types';
import { hasAny } from './owned';
import { EXERCISES } from './exercises';
import type { HowTo } from './types';

/** The steps and the cue for a move as this person does it: their variant, and a band when it is all they have for it. */
export function howTo({ exerciseId, variant }: Pick<PlannedMove, 'exerciseId' | 'variant'>, owned: readonly Equipment[]): HowTo | undefined {
  const move = EXERCISES.find(({ id }) => id === exerciseId);
  const usable = move?.equipment.filter((item) => hasAny(owned, [item])) ?? [];
  const isBandOnly = usable.length === 1 && usable[0] === 'band';
  return (variant && move?.byVariant?.[variant]) ?? (isBandOnly ? move?.withBand : undefined) ?? move;
}
