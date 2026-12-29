import type { Equipment } from '@/domain/types';

/** Whether this person has one of these things. A gym has everything of the list. */
export const hasAny = (owned: readonly Equipment[], wanted: readonly Equipment[]): boolean =>
  owned.includes('gym') || wanted.some((item) => owned.includes(item));

/** What somebody needs for a workout with weights. */
export const TO_LIFT: readonly Equipment[] = ['dumbbells', 'band', 'bottles_backpack'];
/** With these, the weight in each hand is worth asking for. In a gym there is every weight. */
export const hasOwnWeights = (owned: readonly string[]): boolean =>
  !owned.includes('gym') && (owned.includes('dumbbells') || owned.includes('bottles_backpack'));
