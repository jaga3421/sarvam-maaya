import { describe, expect, it } from 'vitest';
import { checkReading, type RawReading } from '@/domain/second-reading';

const set = (reps: number | null, seconds: number | null = null, weight_kg: number | null = null) => ({ reps, seconds, weight_kg });
const raw = (entries: RawReading['entries'], more: Partial<RawReading> = {}): RawReading => ({ felt: null, pain_area: null, entries, ...more });
const read = (note: string, entries: RawReading['entries'], more: Partial<RawReading> = {}, today: string[] = []) => checkReading(raw(entries, more), note, today);

describe('checkReading', () => {
  it('keeps what the note says', () => {
    expect(read('Push-ups paththu, ettu', [{ move: 'push_up', said: 'Push-ups', sets: [set(10), set(8)] }], { felt: 'hard', pain_area: 'knee' })).toEqual({
      moves: [{ exerciseId: 'push_up', said: 'Push-ups', sets: [{ reps: 10, holdSeconds: null, weightKg: null }, { reps: 8, holdSeconds: null, weightKg: null }] }],
      felt: 'hard', pain: { area: 'knee' },
    });
  });
  it('drops every number that is not in the note, and one that cannot be', () => {
    expect(read('squats 10 and 900', [{ move: 'squat', said: 'squats', sets: [set(10, null, 40), set(100), set(900)] }]).moves[0]!.sets)
      .toEqual([{ reps: 10, holdSeconds: null, weightKg: null }]);
  });
  it('drops a move whose name is not in the note', () => {
    expect(read('squats 10', [{ move: 'push_up', said: 'push ups', sets: [set(10)] }, { move: 'squat', said: '', sets: [set(10)] }]).moves).toEqual([]);
  });
  it('trusts our own names more than the choice of the model, and knows only our moves', () => {
    const { moves } = read('baithak 10, burpees 10, wall sits 10', [
      { move: 'push_up', said: 'baithak', sets: [set(10)] }, { move: 'rm -rf', said: 'burpees', sets: [set(10)] }, { move: 'unknown', said: 'wall sits', sets: [set(10)] },
    ]);
    expect(moves.map(({ exerciseId }) => exerciseId)).toEqual(['squat', null, null]);
  });
  it('reads a felt or an area it does not know as none, and asks about a pain without a place', () => {
    expect(read('ok', [], { felt: 'amazing', pain_area: 'none' })).toMatchObject({ felt: null, pain: null });
    expect(read('ok', [], { pain_area: 'left big toe' }).pain).toEqual({ area: null });
    expect(read('ok', [], { pain_area: 'lower back' }).pain).toEqual({ area: 'back' });
  });
});

it('takes "squats" for the one kind of squat of today', () => {
  const read = (said: string, today: string[]) => checkReading({ felt: null, pain_area: null, entries: [{ move: 'squat', said, sets: [{ reps: null, seconds: null, weight_kg: 10 }] }] }, `${said} were ok, used 10 kg`, today).moves[0]!.exerciseId;
  expect(read('Squats', ['goblet_squat', 'curl'])).toBe('goblet_squat');
  expect(read('Squats', ['squat', 'goblet_squat'])).toBe('squat');
  expect(read('Squats', ['curl'])).toBe('squat');
});
