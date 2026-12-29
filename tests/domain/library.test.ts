import { describe, expect, it } from 'vitest';
import { EXERCISES } from '@/domain/library/exercises';
import { howTo } from '@/domain/library/how-to';
import { FILL, SLOTS } from '@/domain/plan';
import type { Equipment, PushUpVariant } from '@/domain/types';

const ids = EXERCISES.map((move) => move.id);

describe('exercises', () => {
  it('has 23 moves with unique IDs', () => {
    expect(ids).toHaveLength(23);
    expect(new Set(ids).size).toBe(23);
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
      expect(words(move.id, ['gym', 'band'])).not.toMatch(/band/);
    }
  });
});
