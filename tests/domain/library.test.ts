import { describe, expect, it } from 'vitest';
import { EXERCISES } from '@/domain/library/exercises';
import { MEAL_AFTER, MEAL_BEFORE, pickTip, RECOVERY, STRETCH } from '@/domain/library/tips';
import type { BodyArea, FoodPreference, Injury } from '@/domain/types';

const ids = EXERCISES.map((move) => move.id);

describe('exercises', () => {
  it('has 15 moves with unique IDs', () => {
    expect(ids).toHaveLength(15);
    expect(new Set(ids).size).toBe(15);
  });
  it.each(EXERCISES)('$id: base amounts are inside min and max, and the texts are short', (move) => {
    for (const [, amount] of Object.values(move.base)) {
      expect(amount).toBeGreaterThanOrEqual(move.min);
      expect(amount).toBeLessThanOrEqual(move.max);
    }
    for (const step of move.steps) expect(step.length).toBeLessThanOrEqual(60);
    expect(move.cue.length).toBeLessThanOrEqual(40);
  });
  it('has every move that the plan slots and the fill list use', () => {
    const used = [
      'push_up', 'plank', 'squat', 'glute_bridge', 'cat_cow', 'downward_dog', 'reverse_lunge', 'tree_pose',
      'childs_pose', 'warrior_2', 'goblet_squat', 'bent_over_row', 'curl', 'floor_press', 'shoulder_press',
    ];
    expect(ids).toEqual(expect.arrayContaining(used));
  });
});

describe('pickTip', () => {
  const date = '2026-12-26';
  const person = (food: FoodPreference, area?: BodyArea, cleared = false) => ({
    food,
    injuries: area ? [{ id: 'injury-1', area, since: '2026-12-20', cleared, source: 'setup' } satisfies Injury] : [],
  });

  it('gives the examples for 26 December 2026', () => {
    const veg = person('veg');
    expect(pickTip(MEAL_BEFORE, veg, date).id).toBe('poha');
    expect(pickTip(MEAL_AFTER, veg, date).id).toBe('curd_fruit');
    expect(pickTip(STRETCH, veg, date).id).toBe('shoulder_rolls');
    expect(pickTip(RECOVERY, veg, date).id).toBe('chest_stretch');
  });
  it('leaves out tips that load an open injury', () => {
    const knee = person('veg', 'knee');
    expect(pickTip(STRETCH, knee, date).id).toBe('wrist_circles');
    expect(pickTip(RECOVERY, knee, date).id).toBe('calf_stretch');
  });
  it('ignores a cleared injury', () => {
    expect(pickTip(STRETCH, person('veg', 'knee', true), date).id).toBe('shoulder_rolls');
  });

  const seen = (food: FoodPreference) => new Set(
    Array.from({ length: 20 }, (_, i) => pickTip(MEAL_AFTER, person(food), `2026-12-${i + 10}`).id));
  it('keeps to the food preference, and "none" allows everything', () => {
    expect(seen('vegan')).toEqual(new Set(['dal_rice', 'chana']));
    expect(seen('egg')).toEqual(new Set(['dal_rice', 'chana', 'curd_fruit', 'egg_roti']));
    expect(seen('none').size).toBe(MEAL_AFTER.length);
  });
  it('starts every list with a tip that suits everyone', () => {
    for (const [first] of [MEAL_BEFORE, MEAL_AFTER, STRETCH, RECOVERY]) {
      expect(first.foods).toBeUndefined();
      expect(first.loads).toBeUndefined();
    }
  });
});
