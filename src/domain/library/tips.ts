import { epochDay } from '@/domain/time';
import type { BodyArea, FoodPreference, LocalDate, Profile } from '@/domain/types';

export interface Tip { id: string; text: string; foods?: FoodPreference[]; loads?: BodyArea[]; /** Only on a day with this move. */ move?: string }

export const MEAL_BEFORE: Tip[] = [
  { id: 'banana', text: 'A banana a while before you train is easy on the stomach.' },
  { id: 'poha', text: 'Poha or idli a couple of hours before works well.' },
  { id: 'water', text: 'Drink some water before you start.' },
  { id: 'curd_rice', text: 'Curd rice a couple of hours before is light and simple.', foods: ['veg', 'egg', 'non_veg'] },
];
export const MEAL_AFTER: Tip[] = [
  { id: 'dal_rice', text: 'Dal and rice is a simple meal after training.' },
  { id: 'chana', text: 'Boiled chana or sprouts make a good snack after training.' },
  { id: 'curd_fruit', text: 'Curd with fruit is an easy snack after training.', foods: ['veg', 'egg', 'non_veg'] },
  { id: 'egg_roti', text: 'Eggs with roti make a simple meal after training.', foods: ['egg', 'non_veg'] },
  { id: 'fish_rice', text: 'Fish or chicken with rice makes a simple meal after training.', foods: ['non_veg'] },
];
export const STRETCH: Tip[] = [
  { id: 'warm_up', text: 'Take two minutes to warm up slowly before the first set.' },
  { id: 'shoulder_rolls', text: 'Roll your shoulders slowly before you start.', loads: ['shoulder', 'neck'] },
  { id: 'wrist_circles', text: 'Circle your wrists a few times before push-ups.', loads: ['wrist'], move: 'push_up' },
  { id: 'march', text: 'March on the spot for a minute to warm up.', loads: ['knee', 'hip', 'ankle'] },
];
export const RECOVERY: Tip[] = [
  { id: 'sleep', text: 'Try to sleep at your usual time tonight.' },
  { id: 'chest_stretch', text: 'Stretch your chest in a doorway for a few slow breaths.', loads: ['shoulder'] },
  { id: 'calf_stretch', text: 'Stretch your calves against a wall for a few slow breaths.', loads: ['ankle'] },
  { id: 'easy_walk', text: 'A short, easy walk this evening will feel good.', loads: ['knee', 'hip', 'ankle'] },
];

/** The tip for that date, among those that fit the person's food preference, open injuries and the moves of the workout. */
export function pickTip(
  list: readonly Tip[], profile: Pick<Profile, 'food' | 'injuries'>, date: LocalDate, moves: readonly { exerciseId: string }[] = [],
): Tip {
  const hurt = new Set(profile.injuries.filter((injury) => !injury.cleared).map((injury) => injury.area));
  const fits = list.filter((tip) =>
    (!tip.foods || profile.food === 'none' || tip.foods.includes(profile.food))
    && !tip.loads?.some((area) => hurt.has(area))
    && (!tip.move || moves.some(({ exerciseId }) => exerciseId === tip.move)));
  return fits[epochDay(date) % fits.length];
}
