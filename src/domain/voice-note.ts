import { EXERCISES } from './library/exercises';
import { painWords } from './pain-words';
import type { BodyArea, Felt, LanguageChoice, PlannedMove } from './types';

// Turns what the speech service wrote into a draft of the log. Everything in here is somebody's speech, so it is only
// data: it can fill boxes that a person then checks, and nothing else.

export const NOTE_TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

export interface DraftSet { reps: number | null; holdSeconds: number | null; weightKg: number | null; check: boolean }
export interface DraftEntry {
  /** Null when no move has that name. */
  exerciseId: string | null;
  said: string;
  sets: DraftSet[];
  /** The name was only a part of the move's name. */
  check: boolean;
}
export interface LogDraft {
  heard: string;
  entries: DraftEntry[];
  felt: Felt | null;
  note: string;
  painGuess: { area: BodyArea | null; urgent: boolean } | null;
  problem?: 'empty' | 'unreadable';
}

/** The parts of the answer that are used. */
export interface HeardNote {
  transcript: string;
  text: string;
  degraded: string | null;
  corrections: { heard: string; wrote: string }[];
  output: { text: string | null; degraded: string | null } | null;
}

export const MOST = { moves: 12, sets: 10, reps: 200, seconds: 1800, kg: 200, note: 500, output: 20_000, name: 80 };

const OTHER_NAMES: Record<string, string[]> = {
  push_up: ['pushup', 'press up', 'knee push up', 'wall push up', 'dand'],
  squat: ['baithak', 'body weight squat', 'bodyweight squat'],
  glute_bridge: ['bridge', 'hip bridge', 'hip raise'],
  crunch: ['ab crunch', 'abs crunch', 'abdominal crunch'],
  sit_up: ['situp'],
  leg_raise: ['leg lift', 'lying leg raise'],
  reverse_lunge: ['lunge', 'back lunge'],
  warrior_2: ['warrior', 'warrior two', 'virabhadrasana'],
  tree_pose: ['tree', 'vrikshasana'],
  downward_dog: ['down dog', 'adho mukha'],
  cat_cow: ['cat camel', 'cat and cow'],
  childs_pose: ['child pose', 'balasana'],
  curl: ['bicep curl', 'biceps curl', 'dumbbell curl'],
  shoulder_press: ['overhead press'],
  bent_over_row: ['row', 'dumbbell row'],
  goblet_squat: ['dumbbell squat'],
  floor_press: ['chest press', 'dumbbell press'],
  leg_press: ['leg press machine'],
  seated_row: ['cable row', 'seated cable row', 'machine row', 'row machine'],
  machine_chest_press: ['chest press machine', 'seated chest press'],
  lat_pulldown: ['pulldown', 'lat pull down', 'pull down'],
  leg_curl: ['hamstring curl', 'leg curl machine', 'seated leg curl'],
};

const plain = (name: string): string =>
  name.normalize('NFC').toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
    .split(' ').map((word) => word.replace(/s$/, '')).join(' ');

const NAMES = EXERCISES.map(({ id, name }) => ({ id, names: [...new Set([id, name, ...(OTHER_NAMES[id] ?? [])].map(plain))] }));

/** One text has the other as whole words, so that "row" is not in "arrow". */
const holds = (long: string, short: string): boolean => short !== '' && ` ${long} `.includes(` ${short} `);

/**
 * The move with this name. An exact name wins. After that a shorter name for a move of today ("press" for "floor
 * press"), and then any other overlap. Two moves that fit equally well are a question for the person, not a guess.
 */
export function matchMove(said: string, today: readonly string[]): { exerciseId: string | null; check: boolean } {
  const name = plain(said);
  const planned = NAMES.filter(({ id }) => today.includes(id));
  const exact = (list: typeof NAMES) => list.filter(({ names }) => names.includes(name));
  const shorter = (list: typeof NAMES) => list.filter(({ names }) => names.some((one) => holds(one, name)));
  const longer = (list: typeof NAMES) => list.filter(({ names }) => names.some((one) => holds(name, one)));
  for (const [found, check] of [
    [exact(planned), false], [shorter(planned), true], [exact(NAMES), false], [longer(planned), true], [shorter(NAMES), true], [longer(NAMES), true],
  ] as const) {
    if (found.length > 0) return found.length === 1 ? { exerciseId: found[0]!.id, check } : { exerciseId: null, check: true };
  }
  return { exerciseId: null, check: true };
}

type Loose = Record<string, unknown>;
const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const words = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The JSON object with a list of moves, or null when it is anything else. */
function readOutput(output: HeardNote['output']): (Loose & { moves: Loose[] }) | null {
  if (!output?.text || output.degraded !== null || output.text.length > MOST.output) return null;
  try {
    const value: unknown = JSON.parse(output.text.replace(/^\s*```[a-z]*\s*/i, '').replace(/\s*```\s*$/, ''));
    if (!isRecord(value) || !Array.isArray(value.moves) || value.moves.length > MOST.moves) return null;
    return { ...value, moves: value.moves.filter(isRecord) };
  } catch {
    return null;
  }
}

/** A number inside the limits, or null. `isOff` tells of one that was said but cannot be right. */
function number(value: unknown, most: number, isWhole = false): { value: number | null; isOff: boolean } {
  if (typeof value !== 'number') return { value: null, isOff: false };
  const isFine = Number.isFinite(value) && value >= 0 && value <= most && (!isWhole || Number.isInteger(value));
  return { value: isFine ? value : null, isOff: !isFine };
}

function readSet(raw: Loose, target: PlannedMove | undefined, isUnsure: boolean): DraftSet {
  const reps = number(raw.reps, MOST.reps, true);
  const hold = number(raw.seconds, MOST.seconds);
  const weight = number(raw.weight_kg, MOST.kg);
  const isFar = (value: number | null, planned: number | undefined) => value !== null && !!planned && value > planned * 2;
  return {
    reps: reps.value, holdSeconds: hold.value, weightKg: weight.value,
    check: isUnsure || reps.isOff || hold.isOff || weight.isOff
      || isFar(reps.value, target?.reps) || isFar(hold.value, target?.holdSeconds) || isFar(weight.value, target?.weightKg),
  };
}

/** The one move of today that is a kind of this move: today's goblet squat for "squats" in any language. Null when there is none, or more. */
export function kindOfToday(exerciseId: string, today: readonly string[]): string | null {
  const own = plain(EXERCISES.find(({ id }) => id === exerciseId)?.name ?? '');
  const kinds = NAMES.filter(({ id, names }) => id !== exerciseId && today.includes(id) && names.some((one) => holds(one, own)));
  return !today.includes(exerciseId) && kinds.length === 1 ? kinds[0]!.id : null;
}

/** The draft for one voice note. It never throws, and what cannot be read becomes a note instead of a number. */
export function readNote(heard: HeardNote, items: readonly PlannedMove[]): LogDraft {
  const [transcript, text] = [heard.transcript.trim(), heard.text.trim()];
  const output = readOutput(heard.output);
  // The English note too: it can name a pain that the person said in a language whose words we do not know.
  const guesses = [transcript, text, words(output?.note)].flatMap((one) => painWords(one) ?? []);
  const draft: LogDraft = {
    heard: transcript, entries: [], felt: null, note: '',
    painGuess: guesses.length > 0 ? { area: guesses.find(({ area }) => area)?.area ?? null, urgent: guesses.some(({ urgent }) => urgent) } : null,
  };
  if (!transcript || !text) return { ...draft, problem: 'empty' };
  if (!output) return { ...draft, note: transcript.slice(0, MOST.note), problem: 'unreadable' };

  // A new capital letter or a final "s" is no correction that anyone has to look at.
  const corrected = heard.corrections.filter((one) => plain(one.heard) !== plain(one.wrote)).map(({ wrote }) => plain(wrote));
  const isUnsure = heard.degraded !== null || corrected.some((one) => /\p{N}/u.test(one));
  const today = items.map(({ exerciseId }) => exerciseId);
  for (const move of output.moves) {
    const said = words(move.name).slice(0, MOST.name);
    const rawSets = Array.isArray(move.sets) ? move.sets.filter(isRecord) : [];
    if (!said && rawSets.length === 0) continue;
    const { exerciseId, check } = matchMove(said, today);
    const isNameUnsure = check || corrected.some((one) => holds(plain(said), one));
    const target = items.find((item) => item.exerciseId === exerciseId);
    const sets = rawSets.map((set) => readSet(set, target, isUnsure || rawSets.length > MOST.sets));
    // One move can be told in two parts.
    const before = draft.entries.find((entry) => (exerciseId === null ? plain(entry.said) === plain(said) : entry.exerciseId === exerciseId));
    if (before) {
      before.check ||= isNameUnsure;
      before.sets = [...before.sets, ...sets].slice(0, MOST.sets);
    } else draft.entries.push({ exerciseId, said, sets: sets.slice(0, MOST.sets), check: isNameUnsure });
  }
  draft.felt = output.felt === 'easy' || output.felt === 'right' || output.felt === 'hard' ? output.felt : null;
  draft.note = words(output.note).slice(0, MOST.note);
  // Nothing that was said gets lost without a word.
  if (draft.entries.length === 0 && draft.felt === null && !draft.note) draft.note = text.slice(0, MOST.note);
  return draft;
}

export const OUTPUT_RULES = `Return only one JSON object with exactly these keys, and no other text. Use null for a value that was not said.
"moves": a list with one item for each exercise, in the order spoken. Each item has
  "name": the exercise name in English,
  "sets": a list with one item for each set, each with "reps" (number or null), "seconds" (number or null) and "weight_kg" (number or null).
"felt": "easy", "right", "hard" or null.
"note": anything else the person said about the workout, in English, or null.
Write every value in English. Write every number as digits, also when it was spoken as a word in another language.
"Three sets of ten" means three items in "sets", each with "reps" 10. "10, 8 and 6" means three items with those reps.
Never guess a number that was not said.`;

/** What to listen for: the moves of this workout and the words around the numbers. */
export function vocabularyOf(items: readonly PlannedMove[]): string[] {
  const names = items.flatMap(({ exerciseId }) => EXERCISES.find(({ id }) => id === exerciseId)?.name ?? []);
  const all = [...names, 'sets', 'reps', 'kilo', 'seconds', 'plank'];
  return all.filter((word, i) => all.findIndex((other) => other.toLowerCase() === word.toLowerCase()) === i).slice(0, 20);
}

/** Someone who mixes languages is heard in whichever one they speak. */
export const noteLanguage = ({ code, mix }: LanguageChoice): string => (mix ? 'auto' : `${code}-IN`);
