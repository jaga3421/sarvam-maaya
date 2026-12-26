import { describe, expect, it } from 'vitest';
import { painWords } from '@/domain/pain-words';
import { ask, silent } from '../fixtures/faint-notes.json';

// Invented notes. [SPEAKER] The Tamil and Hindi ones must still be read by somebody who speaks the language every day.

describe.each(Object.entries(ask))('urgent: %s', (_, notes) => {
  it.each(notes)('%s', (note) => expect(painWords(note)?.urgent).toBe(true));
});

describe('ordinary training', () => {
  it.each(silent)('%s', (note) => expect(painWords(note)).toBeNull());
});

describe('losing the balance', () => {
  it('is ordinary in a move that trains it, but not together with another sign', () => {
    expect(painWords('Lost my balance in tree pose')).toBeNull();
    expect(painWords('Lost my balance in tree pose, my head was turning')?.urgent).toBe(true);
    expect(painWords('tree pose la balance pochu, kannu katti pochu')?.urgent).toBe(true);
    expect(painWords('Lost my balance in tree pose and fell down')?.urgent).toBe(true);
  });
});
