import { expect, it } from "vitest";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry, LogDraft } from "@/contracts/logs";
import type { Proposal, TalkReply } from "@/contracts/talk";
import { FIRST_CARD, greetingOf, historyOf, reduce, START, type TalkEvent, type TalkState, type Told } from "@/features/talk/turns";

const run = (...events: TalkEvent[]): TalkState => events.reduce(reduce, START);
const entry = (exerciseId: string | null, ...reps: (number | null)[]): DraftEntry =>
  ({ exerciseId, said: "a move", check: false, sets: reps.map((n) => ({ reps: n, holdSeconds: null, weightKg: null, check: n === null })) });
const draft = (...entries: DraftEntry[]): LogDraft => ({ heard: "words", entries, felt: null, note: "", painGuess: null });
const told = (more: Partial<Told> = {}): Told => ({ words: "push-ups 10", draft: null, workoutId: "w1", history: [], ...more });
const reply = (more: Partial<TalkReply> = {}): TalkReply => ({ say: "Good.", line: null, askPain: null, propose: null, ...more });
const log = (...entries: DraftEntry[]): Proposal => ({ kind: "log", workoutId: "w1", entries, felt: "hard" });
const newest = (state: TalkState) => state.turns.at(-1)!;

it("goes from the words to an answer", () => {
  const thinking = run({ type: "step", step: "recording" }, { type: "step", step: "hearing" }, { type: "said", words: "Hello" });
  expect(thinking).toMatchObject({ step: "thinking", turns: [{ who: "you", text: "Hello" }] });
  const done = reduce(thinking, { type: "answered", reply: reply(), told: told() });
  expect(done).toMatchObject({ step: "ready", turns: [{ who: "you" }, { who: "maaya", text: "Good." }] });
  expect(newest(done).card).toBeUndefined();
});

it("ends the sound only while she speaks", () => {
  expect(run({ type: "step", step: "speaking" }, { type: "silent" }).step).toBe("ready");
  expect(run({ type: "step", step: "recording" }, { type: "silent" }).step).toBe("recording");
});

it("keeps the words after a failure, and clears the message with the next step", () => {
  const failed = run({ type: "said", words: "Hello" }, { type: "failed", text: "No connection." });
  expect(failed).toMatchObject({ step: "ready", trouble: "No connection.", turns: [{ text: "Hello" }] });
  expect(reduce(failed, { type: "step", step: "thinking" }).trouble).toBeNull();
  expect(run({ type: "off", why: "today" })).toMatchObject({ off: "today", step: "ready" });
});

it("shows first what the reader of the recording found, and later what the server made of it", () => {
  const first = run({ type: "answered", reply: reply({ propose: log(entry("push_up", 99)) }), told: told({ draft: draft(entry("push_up", 10, 8)) }) });
  expect(newest(first).card?.proposal).toEqual({ kind: "log", workoutId: "w1", entries: [entry("push_up", 10, 8)], felt: "hard" });
  expect(first.log?.entries).toEqual([{ exerciseId: "push_up", sets: [{ reps: 10 }, { reps: 8 }] }]);
  const changed = reduce(first, { type: "answered", reply: reply({ propose: log(entry("push_up", 10, 7)) }), told: told({ draft: draft(entry("push_up", 7)) }) });
  expect(changed.turns.map(({ card }) => card?.state)).toEqual(["old", "open"]);
  expect(newest(changed).card?.proposal).toEqual(log(entry("push_up", 10, 7)));
});

it("logs without the model, and keeps the moves that were not named", () => {
  const down = reply({ isDown: true, say: "slow" });
  const first = run({ type: "answered", reply: down, told: told({ draft: draft(entry("push_up", 10)) }) });
  expect(newest(first)).toMatchObject({ text: FIRST_CARD, card: { state: "open" } });
  const second = reduce(first, { type: "answered", reply: down, told: told({ draft: draft(entry("squat", 12)) }) });
  expect(second.log?.entries.map(({ exerciseId }) => exerciseId)).toEqual(["push_up", "squat"]);
  expect(newest(run({ type: "answered", reply: down, told: told() })).text).toContain("try again in a moment");
});

it("leaves sets without a number and unknown moves out of what goes back to the server", () => {
  expect(run({ type: "maaya", text: "", proposal: log(entry("push_up", 10, null), entry(null, 5), entry("squat", null)) }).log?.entries)
    .toEqual([{ exerciseId: "push_up", sets: [{ reps: 10 }] }]);
});

it("asks about pain and shows no card", () => {
  const asked = run({ type: "answered", reply: reply({ askPain: "knee" }), told: told({ draft: draft(entry("push_up", 10)) }) });
  expect(asked.ask).toMatchObject({ guess: "knee", told: { words: "push-ups 10" } });
  expect(newest(asked).card).toBeUndefined();
  expect(run({ type: "answered", reply: reply({ askPain: "somewhere" }), told: told() }).ask?.guess).toBeNull();
  expect(reduce(asked, { type: "painAnswered" }).ask).toBeNull();
});

it("closes a card once, and all of them after an urgent report", () => {
  const open = run({ type: "maaya", text: "Right?", proposal: log(entry("push_up", 10)) });
  const done = reduce(open, { type: "card", id: 1, state: "done" });
  expect(done).toMatchObject({ log: null, turns: [{ card: { state: "done" } }] });
  expect(reduce(done, { type: "card", id: 1, state: "gone" })).toBe(done);
  expect(reduce(open, { type: "dropCards" })).toMatchObject({ log: null, turns: [{ card: { state: "gone" } }] });
});

it("sends the last eight bubbles, with cards in words", () => {
  const state = Array.from({ length: 50 }, (_, i): TalkEvent => ({ type: "said", words: `words ${i}` })).reduce(reduce, START);
  expect(state.turns).toHaveLength(40);
  expect(new Set(state.turns.map(({ id }) => id)).size).toBe(40);
  const history = historyOf(reduce(state, { type: "maaya", text: "Right?", proposal: log() }).turns);
  expect(history).toHaveLength(8);
  expect(history.at(-1)).toEqual({ who: "maaya", text: "Right? [card: your sets]" });
  expect(historyOf([{ id: 1, who: "you", text: "a".repeat(600) }])[0]!.text).toHaveLength(400);
});

it("begins with words that fit the address and the day", () => {
  const home = (state: string | null) => ({ displayName: "Asha", plan: { today: { workout: state && { id: "w1", state, moves: [{ name: "Squat", target: "2 × 10" }] } } } }) as unknown as HomeView;
  const none = () => false;
  expect(greetingOf(home("planned"), null, null, none)).toMatchObject({ text: "Hi Asha. What do you want to talk about?", hasChips: true });
  expect(greetingOf(home("planned"), "today", null, none)).toMatchObject({ text: "Well done, Asha. Tell me what you did.", moves: [{ name: "Squat" }] });
  expect(greetingOf(home("done"), "today", null, none).text).toContain("saved already");
  expect(greetingOf(home(null), "today", null, none).text).toContain("no workout to log today");
  expect(greetingOf(home("planned"), "yesterday", null, none).text).toContain("saved already");
  expect(greetingOf(home(null), "yesterday", { id: "w0", state: "skipped", moves: [] } as unknown as WorkoutView, none).text).toBe("Tell me what you did yesterday.");
  expect(greetingOf(home("in_progress"), "today", null, () => true).proposal).toEqual({ kind: "log", workoutId: "w1", entries: [], felt: null });
});
