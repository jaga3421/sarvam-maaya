import { feltWords, lastTime } from './coach-line';
import type { Ctx } from './ctx';
import { plannedMoves, saidMoves } from './facts';
import { EXERCISES } from './library/exercises';
import { numbersOf } from './numbers';
import { endedForPain, withoutLeftOut } from './rest';
import { minutesBetween, sayClock } from './time';
import type { BodyArea, Call, CoachLine, CoachTips, Felt, FoodPreference, Id, Injury, Stretch, Tip, UserDoc } from './types';

// The ideas about food and stretching for one call. A language model writes them from this workout, the clock and the
// food preference. It is not told of injuries or of anything that a person typed. What comes back is checked here. When
// it does not hold there are no ideas, and the coach leaves the topic out: there are no fixed sentences instead.

export interface TipFacts {
  when: 'before' | 'after';
  type: string;
  /** The clock where the person lives, now and at the start of the workout. */
  now: string; startsAt: string;
  /** From now until the start. 0 when it is over or due. */
  minutes: number;
  food: FoodPreference;
  /** Planned before a workout. After it, what was logged, or the plan without numbers when nothing was logged yet. */
  moves: { name: string; amounts: string }[];
  /** What these moves use, by our own list of moves. What most of them use comes first. */
  uses: BodyArea[];
  last?: { day: string; status: string; moves: string[]; felt?: Felt };
  felt?: Felt;
  recent: { food: string[]; stretches: string[] };
  /** Whose cooking one idea comes from. It differs from call to call, or everybody gets the same few snacks. */
  kitchen: string;
}
export const KITCHENS = ['Tamil Nadu or Kerala', 'Gujarat or Maharashtra', 'Punjab or Rajasthan', 'Bengal or Odisha', 'Karnataka or Andhra', 'Uttar Pradesh or Bihar'];

/** Older ideas were for another moment of the day. */
const FRESH_MINUTES = 30;
const REMEMBERED_CALLS = 3;
const MOST_TOLD = 3;

/** Null when the call has no use for ideas: a workout that did not happen, or that pain ended. */
export function tipFacts(doc: UserDoc, ctx: Ctx, call: Pick<Call, 'id' | 'kind' | 'workoutId'>): { facts: TipFacts; key: string } | null {
  const { profile } = doc;
  const workout = doc.workouts.find((item) => item.id === call.workoutId);
  if (!profile || !workout || call.kind === 'reminder') return null;
  const isAfter = call.kind === 'post_workout';
  if (isAfter && (workout.state !== 'done' || endedForPain(doc, workout))) return null;
  const logged = isAfter ? saidMoves(withoutLeftOut(doc, workout)) : [];
  const all = logged.length > 0 ? logged : plannedMoves(workout.items).map((move) => ({ ...move, amounts: isAfter ? '' : move.amounts }));
  const moves = all.map(({ name, amounts }) => ({ name, amounts }));
  if (moves.length === 0) return null;
  const last = isAfter ? null : lastTime(doc, ctx, call);
  const { timeZone, food } = profile;
  const lasting = {
    when: isAfter ? 'after' as const : 'before' as const, type: workout.type, startsAt: sayClock(workout.startAt, timeZone), food, moves, uses: usesOf(all),
    ...(last && { last: { day: last.day, status: last.status, moves: last.moves.map(({ name }) => name), ...(last.felt && { felt: last.felt }) } }),
    ...(isAfter && workout.log?.felt && { felt: workout.log.felt }),
  };
  return {
    // The clock is not in the key: `at` tells how old the ideas are.
    key: JSON.stringify([workout.startAt, lasting]),
    facts: { ...lasting, now: sayClock(ctx.now, timeZone), minutes: Math.max(0, minutesBetween(ctx.now, workout.startAt)), recent: recentOf(doc, call),
      kitchen: KITCHENS[[...call.id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % KITCHENS.length]! },
  };
}

function usesOf(moves: readonly { exerciseId: string }[]): BodyArea[] {
  const used = moves.flatMap(({ exerciseId }) => EXERCISES.find(({ id }) => id === exerciseId)?.loads ?? []);
  const often = (area: BodyArea) => used.filter((one) => one === area).length;
  return [...new Set(used)].toSorted((a, b) => often(b) - often(a));
}

/** The names of what was offered in the last calls of this kind that somebody answered. */
function recentOf(doc: UserDoc, call: Pick<Call, 'id' | 'kind'>): TipFacts['recent'] {
  const tips = doc.calls
    .filter((item) => item.id !== call.id && item.kind === call.kind && item.answeredAt && item.coachLine?.tips)
    .toSorted((a, b) => b.answeredAt!.localeCompare(a.answeredAt!)).slice(0, REMEMBERED_CALLS)
    .map((item) => item.coachLine!.tips!);
  const names = (part: 'food' | 'stretches') => [...new Set(tips.flatMap((one) => one[part].map(({ name }) => name)))];
  return { food: names('food'), stretches: names('stretches') };
}

const VEGETARIAN = 'vegetarian: no meat, no fish, no eggs. Milk products are fine';
/** "No preference" also stands there before a choice, so nobody is offered meat or eggs who has not said that they eat them. */
export const FOOD_WORDS: Record<FoodPreference, string> = {
  veg: VEGETARIAN, none: VEGETARIAN, egg: 'vegetarian with eggs: no meat, no fish', non_veg: 'everything',
  vegan: 'vegan: no meat, no fish, no eggs, no milk, curd, paneer, ghee, butter or honey',
};
/** For the coach, at the start of the food ideas. */
const EATS: Record<FoodPreference, string> = {
  veg: 'Eats vegetarian.', egg: 'Eats vegetarian and eggs.', non_veg: 'Eats everything.', vegan: 'Eats vegan.', none: '',
};
const PARTS: Record<BodyArea, string> = {
  neck: 'neck', shoulder: 'chest and shoulders', elbow: 'arms', wrist: 'wrists', back: 'back', hip: 'hips', knee: 'thighs', ankle: 'calves and ankles', other: 'body',
};
const SOON = 60;
const MEAL = 150;
const timeToEat = (minutes: number): string => (minutes < SOON ? 'The workout is very soon. Only something small and very light that needs no cooking, never a meal'
  : minutes < MEAL ? 'There is time for a light snack, not for a full meal' : 'There is time for a simple, light meal, and for a small snack closer to the workout');

export const tipRules = ({ when, minutes, recent }: Pick<TipFacts, 'when' | 'minutes' | 'recent'>): string => `You help a warm gym buddy in India to prepare a phone call with a beginner. The call is ${when} a workout. You write ideas that fit exactly this workout, this hour and this person.
Reply only with JSON, with every text filled in:
{${['food_1', 'food_2', 'food_3'].map((key) => `"${key}": {"name": "<food>", "say": "<sentence>"}`).join(', ')}, ${['stretch_1', 'stretch_2', 'stretch_3', 'stretch_4'].map((key) => `"${key}": {"name": "<move>", "say": "<sentence>", "loads": ["<part>"]}`).join(', ')}}
The parts for "loads" are neck, shoulder, elbow, wrist, back, hip, knee and ankle.

Food: what to eat or drink ${when} the workout.
- Three different ideas, none like another: ${when === 'after' ? 'food_1 is a snack, food_2 is a cooked home meal for this hour, food_3 is something to drink'
    : minutes < SOON ? 'food_1 is something fresh, food_2 is something dry or roasted, food_3 is something to drink' : 'food_1 is something fresh, food_2 is something dry or roasted, food_3 is something home-cooked and light'}.
- Everyday food in Indian homes, that fits "time_now" and "time_to_eat". Do not begin with the first food that everybody names. One idea is from the kitchen in "one_from", if something there fits. Do not name the place.
- Keep strictly to "food_preference".
- "name" is the food. "say" suggests it, says how to have it, and names everything important that is in it, because the person may not be able to eat something.

Stretches: ${when === 'before' ? 'gentle warm-up moves for the parts in "parts_used". Movement, not long holds' : 'stretch_1 to stretch_3 are gentle stretches for the parts in "parts_used". stretch_4 is about rest or sleep tonight'}.
- Each of them is for another part in "parts_used", the first ones first, and "say" names that part. The move must really reach the part: the head moves for the neck, the arms for chest and shoulders, the legs for hips, thighs and calves.
- For a beginner: slow and easy, with a wall to hold on to when it needs balance. No rolling of the head, no bouncing, no pushing into a stretch.
- "say" tells how to do it, so that somebody can follow it by ear. No equipment.
- No exercise of a workout, such as squats, push-ups, lunges, planks or jumps.
- "loads" lists every part of the body that moves or carries weight in it. Empty for sleep.

Every "say":
- One short spoken English sentence of 8 to 16 words, as a friend would say it. It ends with a full stop, and has no other full stop, question, bracket, digit or quotation mark.
- No numbers and no amounts: no digits, no number words, no grams, cups, bowls, glasses, spoons or handfuls, no hours, minutes or seconds, no counts. "A few slow circles" is fine.
- For food, say only what it is and how to have it, never what it does or why. The words of "name" are in it. No energy, sugars, protein, vitamins, stomach, throat, hydration, digestion, recovery, soreness, pain, injury, weight or illness. No medicine, supplement, powder, coffee or alcohol.
- Do not mention these rules, the clock or the day.${recent.food.length + recent.stretches.length > 0 ? `
The person has heard these already, so give none of them and nothing nearly the same: ${[...recent.food, ...recent.stretches].join(', ')}.` : ''}`;

export function tipInput({ when, type, now, startsAt, minutes, food, moves, uses, last, felt, kitchen }: TipFacts): string {
  const isBefore = when === 'before';
  return JSON.stringify({
    time_now: now, ...(isBefore && { workout_starts: startsAt, minutes_until_start: minutes }), workout: type,
    moves: moves.map(({ name, amounts }) => (amounts ? `${name}: ${amounts}` : name)), parts_used: uses.map((area) => PARTS[area]),
    ...(felt && { it_felt: feltWords(felt) }), ...(last && { last_time: { ...last, ...(last.felt && { felt: feltWords(last.felt) }) } }),
    food_preference: FOOD_WORDS[food], one_from: kitchen, meal_at_this_hour: mealAt(now), time_to_eat: isBefore ? timeToEat(minutes) : 'The workout is over. A snack or the next meal of the day, whatever fits the hour',
  });
}

type Meal = 'breakfast' | 'lunch' | 'evening snack' | 'dinner';
/** The meal that comes next at a clock time such as "1:15 PM". */
function mealAt(clock: string): Meal {
  const [, hour = '0', half] = /^(\d+):\d+ ([AP])M$/.exec(clock) ?? [];
  const at = (Number(hour) % 12) + (half === 'P' ? 12 : 0);
  return at < 11 ? 'breakfast' : at < 16 ? 'lunch' : at < 19 ? 'evening snack' : 'dinner';
}

const words = (list: string): RegExp => new RegExp(`(?<![a-z])(?:${list})(?![a-z])`);
const MEAT = words('meats?|chicken|mutton|lamb|goat|beef|pork|ham|bacon|sausages?|salami|keema|kebabs?|turkey|duck|liver|broth|fish|prawns?|shrimps?|tuna|salmon|sardines?|mackerel|anchov(?:y|ies)|crabs?|seafood|meen|surmai|bangda|rohu');
const EGG = words('eggs?|omelett?es?|anda|bhurji|mayonnaise|mayo|custard|cakes?');
const DAIRY = words('milk|milky|milkshakes?|curds?|dahi|yogh?urts?|paneer|cheese|ghee|butter|buttery|buttermilk|chaas|chaach|lassi|raita|kadhi|cream|malai|makhani|khoa|kheer|payasam|shrikhand|rabri|halwa|laddoos?|ladoos?|barfi|custard|chai|tea|whey|honey|dairy');
/** "Coconut milk" is no milk, "peanut butter" is no butter. */
const PLANT_KIND = /(?<![a-z])(?:coconut|soya?|almond|oat|cashew|peanut|nut|plant|vegan) (?:milk|curd|yogh?urt|butter|paneer|cheese)(?![a-z])/g;
const VEG_BHURJI = /(?<![a-z])(paneer|tofu|soya?|besan) (?:bhurji|keema)(?![a-z])/g;
/** For nobody, whatever they eat. */
const NEVER = words('beef|pork|coffee|espresso|caffeine|alcohol|beer|wine|rum|energy drinks?|soda|cola');
const MEALS = words('meals?|rice|biryani|pulao|curry|curries|dal|sambar|rajma|chole|rotis?|chapatis?|parathas?|naan|puris?|poori|dosas?|idlis?|upma|poha|pongal|khichdi|thali|pasta|noodles|sandwich(?:es)?|lunch|dinner');
const OTHER_MEAL: Record<Meal, RegExp> = { breakfast: words('lunch|dinner|supper|evening|tonight'), lunch: words('breakfast|dinner|supper|morning|tonight'), 'evening snack': words('breakfast|lunch|morning'), dinner: words('breakfast|lunch|morning') };
const HEALTH = new RegExp([
  '(?<![a-z])(?:pain|ache|aching|achy|hurt|injur|sore|cramp|strain|sprain|swell|swoll|numb|dizz|faint|ill(?![a-z])|illness|sick|disease|condition(?![a-z])|diabet|blood|pressure|cholesterol|asthma|arthrit|sciatic|tendon|slipped|doctor|physio|medic|tablet|pills?(?![a-z])|capsule|ibuprofen|paracetamol|balm|ointment|spray|ice pack|heat(?:ing)? pad)',
  '(?<![a-z])(?:protein|carb|calor|fibre|fiber|vitamin|mineral|potassium|magnesium|calcium|iron(?![a-z])|sodium|electrolyte|glucose|nutri|antioxid|supplement|(?:protein|whey|energy) powder|sugars|creatine|diet|(?:body |lose |losing |gain )weight|weight (?:loss|gain)|overweight|fat(?![a-z])|metabol|detox|immun|inflam)',
  '(?<![a-z])(?:energ|fuel|digest|stomach|tummy|stamina|recover|repair|rebuild|heal|cure|treatment|therap|prevent|protect|avoid|reduc|reliev|relief|boost|burn|circulat|lactic|safe(?![a-z])|safely)',
].join('|'));
const AMOUNTS = words('grams?|kilos?|kg|ml|litres?|liters?|cups?|bowls?|bowlfuls?|glass(?:es)?|spoons?|spoonfuls?|teaspoons?|tablespoons?|handfuls?|plates?|portions?|servings?|half|double|twice|thrice|dozen|hours?|minutes?|seconds?|reps?|sets?|times');
const EXERCISE = words('push ups?|pushups?|squats?|squatting|lunges?|lunging|planks?|burpees?|jump|jumps|jumping|jacks?|hop|hops|hopping|skipping|crunch(?:es)?|sit ups?|leg raises?|pull ups?|(?:floor|shoulder|bench|chest|overhead|leg) press(?:es)?|curls?|rows?|(?:lat )?pull ?downs?|run|running|jog|jogging|sprints?|headstands?|handstands?|bounce|bouncing|dumbbells?|bands?|bottles?|weights');

/** The neck is not for circles, and nothing here is fast. */
const RISKY = words('(?:neck|head) (?:rolls?|circles?|rotations?)|(?:roll|circle|rotate|spin) (?:your |the )?(?:head|neck)|roll it|as far as|force|forcefully|hard|fast|quickly');
/** "Have a small bowl of poha" holds an amount. Without it the sentence is as good. */
const HELPINGS = /(?<![a-z])(?:a|an|some) (?:(?:small|little|light|tiny|warm|cool|fresh) )*(?:bowl|plate|cup|glass|handful|piece|portion|serving|spoon|spoonful)(?:ful)? of /gi;
const tidySay = (say: string): string => say.normalize('NFC').trim().replace(HELPINGS, '').replace(/ (?:right )?now(?=\.$)/i, '');

const REFUSED: Record<FoodPreference, RegExp[]> = { veg: [MEAT, EGG], none: [MEAT, EGG], egg: [MEAT], non_veg: [], vegan: [MEAT, EGG, DAIRY] };
// [SPEAKER] The same for the chat, which also speaks Hindi and Tamil.
const OWN_MEAT = /चिकन|मटन|मछली|मांस|मीट|சிக்கன்|மட்டன்|மீன்|இறைச்சி|கறி சாப்பி/;
const OWN_EGG = /अंड|आमलेट|ऑमलेट|முட்டை|ஆம்லெட்/;
const OWN_DAIRY = /दूध|दही|पनीर|छाछ|लस्सी|घी(?!\p{L})|பால்(?!\p{L})|தயிர்|பனீர்|மோர்(?!\p{L})|நெய்/u;
const OWN = new Map([[MEAT, OWN_MEAT], [EGG, OWN_EGG], [DAIRY, OWN_DAIRY]]);
/** Whether a sentence names no food that this person does not eat. What they have named themselves may be answered. */
export function suitsEater(say: string, food: FoodPreference, asked: string): boolean {
  const has = (text: string, list: RegExp) => list.test(loose(text).replace(PLANT_KIND, 'plant food').replace(VEG_BHURJI, '$1')) || OWN.get(list)!.test(text);
  return REFUSED[food].every((list) => !has(say, list) || has(asked, list));
}

const loose = (text: string): string => text.toLowerCase().replace(/[\u2018\u2019]/g, '\'').replace(/[-\u2010-\u2015]/g, ' ').replace(/\s+/g, ' ').trim();

/** What is wrong with the words of any idea, or null. */
function problemIn({ name, say }: Tip, mayBeOne: boolean): string | null {
  if (!/^[\p{Script=Latin}\p{M} ,'\u2018\u2019-]{2,60}$/u.test(name)) return 'name';
  if (say.length < 15 || say.length > 120) return 'length';
  if (!/^\p{Lu}[\p{Script=Latin}\p{M} ,'\u2018\u2019\u2013\u2014-]+\.$/u.test(say)) return 'signs';
  const text = loose(`${name}. ${say}`).replace(/figure four/g, 'figure');
  if (HEALTH.test(text)) return 'health';
  if (AMOUNTS.test(text) || numbersOf(text).some(({ value, isWord }) => !(isWord && value === 1 && mayBeOne))) return 'amount';
  return null;
}

export function problemWithFood(tip: Tip, { food, when, minutes, now }: Pick<TipFacts, 'food' | 'when' | 'minutes' | 'now'>): string | null {
  const text = loose(`${tip.name}. ${tip.say}`).replace(PLANT_KIND, 'plant food').replace(VEG_BHURJI, '$1');
  if (NEVER.test(text)) return 'never';
  if (REFUSED[food].some((list) => list.test(text))) return 'preference';
  if (when === 'before' && minutes < SOON && MEALS.test(text)) return 'heavy';
  // Hours before a workout, a later meal is also right.
  if ((when === 'after' || minutes < MEAL) && OTHER_MEAL[mealAt(now)].test(text)) return 'hour';
  // The coach sees only the sentence.
  const said = loose(tip.say);
  if (!loose(tip.name).split(/[ ,]+/).some((word) => word.length > 2 && said.includes(word.replace(/s$/, '')))) return 'unnamed';
  if (/hydrat|belly/.test(text)) return 'claim';
  return problemIn(tip, false);
}

/** Words for a part that a stretch is for, and the words of which one must move it. "Reach your arms up to stretch your neck" does not. */
const REACHES: [part: string, movers: RegExp][] = [
  ['neck', words('heads?|ears?|chin|look|looking|nod|nodding|gaze|turn|tilt')],
  ['shoulders?|arms?|chest|upper back|wrists?|forearms?', words('shoulders?|arms?|elbows?|hands?|palms?|fingers?|fists?|wrists?|chest|breaths?|breathe|twists?|cobra|child\'s pose|cat cow|all fours|shrug|shrugs|wall|doorway')],
  ['hips?|glutes?|thighs?|hamstrings?|quads?|calf|calves|ankles?|knees?|legs?', words('legs?|thighs?|knees?|hips?|foot|feet|heels?|toes?|ankles?|steps?|stepping|stand|standing|sit|sitting|squat|lie|lying|kneel|kneeling|walk|walking|march|marching|fold|folding|bend|bending|hinge|lean|leaning|bridge|butterfly|pigeon|child\'s pose|downward dog')],
];
const FOR_PART = REACHES.map(([part, movers]) => ({
  movers, claim: new RegExp(`(?<![a-z])(?:(?:to |and )?(?:gently |softly |slowly )?(?:stretch(?:es|ing)?|loosen(?:s|ing)?|open(?:s|ing)?|relax(?:es|ing)?|warm(?:s|ing)?|ease(?:s)?|easing|release(?:s)?|releasing|wake(?:s)?|waking|feel(?:s|ing)?)(?: (?:up|out|it|the stretch|a stretch|in|along|for))*|for) (?:your |the )?(?:[a-z]+ )?(?:${part})(?![a-z])`, 'g'),
}));
/** Whether the sentence says that it is for a part of the body which nothing in it moves. */
const mixesParts = (say: string): boolean => FOR_PART.some(({ claim, movers }) => {
  const rest = say.replace(claim, ' ; ');
  return rest !== say && !movers.test(rest);
});

export function problemWithStretch(tip: Tip): string | null {
  const text = loose(`${tip.name}. ${tip.say}`);
  return EXERCISE.test(text) ? 'exercise' : RISKY.test(text) ? 'risky' : mixesParts(loose(tip.say)) ? 'parts' : problemIn(tip, true);
}

const isNear = (a: string, b: string): boolean => a.includes(b) || b.includes(a);
/** Different from each other, and the new ones first. What was told lately only fills up. */
function pick<T extends Tip>(all: T[], told: readonly string[]): T[] {
  const different = all.filter(({ name }, i) => !all.slice(0, i).some((other) => isNear(loose(other.name), loose(name))));
  const isOld = ({ name }: T) => told.some((one) => isNear(loose(one), loose(name)));
  const fresh = different.filter((tip) => !isOld(tip));
  return fresh.length >= FEWEST ? fresh : [...fresh, ...different.filter(isOld)];
}

const FEWEST = 2;
const MOST = 5;
export interface RawTips { food: Tip[]; stretches: Stretch[] }

/** These could do harm, so one of them takes its whole topic with it: the others cannot be trusted either. */
const GRAVE = ['never', 'preference', 'health'];

/** By what its writer said, because the words name more than the stretch is for. */
const isFor = ({ loads }: Stretch, uses: readonly BodyArea[]): boolean => loads.length === 0 || loads.some((area) => uses.includes(area));

/** The ideas that may be told. One that only breaks the form leaves alone. Better no idea than a wrong one. */
export function checkTips({ food, stretches }: RawTips, facts: TipFacts): RawTips {
  const hold = <T extends Tip>(all: T[], told: readonly string[], problem: (tip: T) => string | null): T[] => {
    const tidy = all.map((tip) => ({ ...tip, name: tip.name.trim(), say: tidySay(tip.say) }));
    const problems = tidy.map(problem);
    if (tidy.length > MOST || problems.some((one) => one !== null && GRAVE.includes(one))) return [];
    const picked = pick(tidy.filter((_, i) => problems[i] === null), told);
    return picked.length < FEWEST ? [] : picked;
  };
  return {
    food: hold(food, facts.recent.food, (tip) => problemWithFood(tip, facts)),
    // Those for what the moves use come first.
    stretches: hold(stretches, facts.recent.stretches, problemWithStretch).toSorted((a, b) => Number(isFor(b, facts.uses)) - Number(isFor(a, facts.uses))),
  };
}

const AREAS: readonly BodyArea[] = ['neck', 'shoulder', 'elbow', 'wrist', 'back', 'hip', 'knee', 'ankle'];
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * Every idea in a reply, whether it is asked for by name, "food_1", or came as a list under "food". One without its words is
 * passed over. Without "loads", which the model sometimes leaves out, the words of the idea decide what it moves.
 */
export function ideasIn(reply: unknown): RawTips {
  const all: RawTips = { food: [], stretches: [] };
  const look = (key: string, value: unknown): void => {
    if (!isObject(value)) return;
    if (typeof value.say !== 'string' || typeof value.name !== 'string') {
      // A list has no names of its own.
      for (const [name, inside] of Object.entries(value)) look(/^\d+$/.test(name) ? key : name, inside);
      return;
    }
    const tip = { name: value.name, say: value.say };
    if (/^food/i.test(key)) all.food.push(tip);
    if (/^stretch/i.test(key)) all.stretches.push({ ...tip, loads: AREAS.filter((area) => Array.isArray(value.loads) && value.loads.includes(area)) });
  };
  look('', reply);
  return all;
}

/** Which parts of the body the words of an idea speak of. Too many rather than too few. */
const LOADS: [words: RegExp, areas: BodyArea[]][] = [
  [words('necks?|heads?|chin|ears?|shoulders?|look|looking'), ['neck']],
  [words('shoulders?|arms?|chest|doorway|overhead|elbows?|upper body|triceps?|biceps?'), ['shoulder', 'elbow']],
  [words('wrists?|hands?|fingers?|palms?|forearms?|fists?|all fours|cat cow|downward dog|wall|doorway'), ['wrist', 'elbow', 'shoulder']],
  [words('back|spine|twists?|twisting|waist|torso|trunk|body|sides?|core|fold|forward|bend|bending|lean|leaning|cobra|child\'s pose|cat cow|cat|bridge'), ['back']],
  [words('hips?|glutes?|pelvis|legs?|thighs?|hamstrings?|quads?|groin|butterfly|pigeon|march|marching|steps?|stepping|walk|walking|stroll|fold|child\'s pose|bridge|lying|sit|sitting|knees?'), ['hip', 'back']],
  [words('knees?|kneel|kneeling|legs?|thighs?|quads?|hamstrings?|calf|calves|march|marching|steps?|stepping|walk|walking|stroll|heels?|child\'s pose|butterfly|pigeon|all fours|cat cow'), ['knee']],
  [words('ankles?|foot|feet|toes?|tiptoes?|heels?|legs?|calf|calves|march|marching|steps?|stepping|walk|walking|stroll|standing'), ['ankle']],
];
const REST = words('sleep|bed|bedtime|early night|rest|nap');

/** Whether an idea leaves every open injury alone. One that we cannot place is left out for anybody with an injury. */
export function sparesInjuries({ name, say, loads }: Stretch, injuries: readonly Pick<Injury, 'area' | 'cleared'>[]): boolean {
  const open = injuries.filter(({ cleared }) => !cleared).map(({ area }) => area);
  if (open.length === 0) return true;
  const text = loose(`${name}. ${say}`);
  const areas = new Set([...loads, ...LOADS.flatMap(([list, found]) => (list.test(text) ? found : []))]);
  if (areas.size === 0) return REST.test(text);
  return !open.includes('other') && !open.some((area) => areas.has(area));
}

/** Keeps the ideas with a call, if they are still about the same. A short call that is on already can still take them. */
export function keepTips(doc: UserDoc, ctx: Ctx, callId: Id, tips: CoachTips): { doc: UserDoc; result: boolean } {
  const call = doc.calls.find((item) => item.id === callId);
  const mayUse = call && (call.state === 'scheduled' || call.state === 'ringing' || (call.state === 'in_call' && call.engine === 'scripted'));
  if (!mayUse || tipFacts(doc, ctx, call)?.key !== tips.madeFrom) return { doc, result: false };
  const coachLine: CoachLine = { ...(call.coachLine ?? { madeFrom: '', own: '', english: '' }), tips };
  return { doc: { ...doc, calls: doc.calls.map((item) => (item === call ? { ...call, coachLine } : item)) }, result: true };
}

/** Whether the ideas of this call can still be told now. */
export function areTipsReady(doc: UserDoc, ctx: Ctx, call: Call): boolean {
  const tips = call.coachLine?.tips;
  return !!tips && tipFacts(doc, ctx, call)?.key === tips.madeFrom && minutesBetween(tips.at, ctx.now) <= FRESH_MINUTES;
}

/** `eats` tells how the person eats, when they have said it. The others hold one sentence for each idea, or none. */
export interface ReadyTips { eats: string; food: string[]; stretches: string[] }
export const NO_TIPS: ReadyTips = { eats: '', food: [], stretches: [] };

/** The ideas to tell now. Injuries are looked at here and not when they were written, so that a new one counts at once. */
export function readyTips(doc: UserDoc, ctx: Ctx, call: Call): ReadyTips {
  const eats = doc.profile ? EATS[doc.profile.food] : '';
  if (!areTipsReady(doc, ctx, call)) return { ...NO_TIPS, eats };
  const { food, stretches } = call.coachLine!.tips!;
  const say = (tips: readonly Tip[]) => tips.slice(0, MOST_TOLD).map((tip) => tip.say);
  return { eats, food: say(food), stretches: say(stretches.filter((tip) => sparesInjuries(tip, doc.profile!.injuries))) };
}
