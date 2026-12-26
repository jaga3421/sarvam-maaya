import { describe, expect, it } from 'vitest';
import { EXERCISES } from '@/domain/library/exercises';
import { howTo } from '@/domain/library/how-to';
import { MEAL_AFTER, MEAL_BEFORE, pickTip, RECOVERY, STRETCH } from '@/domain/library/tips';
import { FILL, SLOTS } from '@/domain/plan';
import type { BodyArea, Equipment, FoodPreference, Injury, PushUpVariant } from '@/domain/types';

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
    for (const { steps, cue } of [move, ...Object.values(move.byVariant ?? {}), ...(move.withBand ? [move.withBand] : [])]) {
      for (const step of steps) expect(step.length, step).toBeLessThanOrEqual(60);
      expect(cue.length).toBeLessThanOrEqual(40);
    }
  });
  it('has every move that the plan slots and the fill list use', () => {
    const used = [...Object.values(SLOTS).flat(2), ...FILL];
    expect(ids).toEqual(expect.arrayContaining(used));
  });
});

describe('howTo', () => {
  const words = (exerciseId: string, owned: Equipment[], variant?: PushUpVariant) => {
    const { steps, cue } = howTo({ exerciseId, variant }, owned)!;
    return [...steps, cue].join(' ');
  };
  it('explains each push-up as it is done', () => {
    expect(words('push_up', [], 'wall')).toMatch(/^Face a wall/);
    expect(words('push_up', [], 'wall')).not.toMatch(/floor/);
    expect(words('push_up', [], 'knee')).toMatch(/^Knees on the floor/);
    expect(words('push_up', [], 'full')).toMatch(/body in one straight line/);
  });
  it('says where the band goes, and speaks of weights only to someone who has them', () => {
    for (const move of EXERCISES.filter(({ equipment }) => equipment.includes('band'))) {
      expect(words(move.id, ['mat', 'band'])).toMatch(/^Stand on the band/);
      expect(words(move.id, ['band'])).not.toMatch(/weight/i);
      expect(words(move.id, ['band', 'dumbbells'])).not.toMatch(/band/);
      expect(words(move.id, ['bottles_backpack'])).not.toMatch(/band/);
    }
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
    expect(pickTip(STRETCH, veg, date, [{ exerciseId: 'push_up' }]).id).toBe('shoulder_rolls');
    expect(pickTip(RECOVERY, veg, date).id).toBe('chest_stretch');
  });
  it('leaves out tips that load an open injury', () => {
    const knee = person('veg', 'knee');
    expect(pickTip(STRETCH, knee, date, [{ exerciseId: 'push_up' }]).id).toBe('wrist_circles');
    expect(pickTip(RECOVERY, knee, date).id).toBe('calf_stretch');
  });
  it('speaks of push-ups only on a day that has them', () => {
    const on = (moves: string[]) => Array.from({ length: 12 }, (_, i) =>
      pickTip(STRETCH, person('veg'), `2026-12-${i + 10}`, moves.map((exerciseId) => ({ exerciseId }))).id);
    expect(on(['plank', 'push_up'])).toContain('wrist_circles');
    expect(on(['plank', 'cat_cow'])).not.toContain('wrist_circles');
  });
  it('ignores a cleared injury', () => {
    expect(pickTip(STRETCH, person('veg', 'knee', true), date, [{ exerciseId: 'push_up' }]).id).toBe('shoulder_rolls');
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
