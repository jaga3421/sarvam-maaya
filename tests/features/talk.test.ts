import { expect, it } from "vitest";
import type { HomeView, WorkoutView } from "@/contracts/calls";
import type { DraftEntry, LogDraft } from "@/contracts/logs";
import type { Proposal, TalkReply } from "@/contracts/talk";
import { FIRST_CARD, forDay, greetingOf, historyOf, painAnswerIn, reduce, START, type TalkEvent, type TalkState, type Told } from "@/features/talk/turns";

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

it("shows what the server made of the words, and asks to check where the reader of the recording heard something else", () => {
  const first = run({ type: "answered", reply: reply({ propose: log(entry("push_up", 10, 8), entry("squat", 5)) }), told: told({ draft: draft(entry("push_up", 10, 9)) }) });
  const doubt = entry("push_up", 10, 8);
  doubt.sets[1]!.check = true;
  expect(newest(first).card?.proposal).toEqual(log(doubt, entry("squat", 5)));
  expect(first.log?.entries).toEqual([{ exerciseId: "push_up", sets: [{ reps: 10 }, { reps: 8 }] }, { exerciseId: "squat", sets: [{ reps: 5 }] }]);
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

it("keeps the place of a set without a number in what goes back to the server, and leaves unknown moves out", () => {
  expect(run({ type: "maaya", text: "", proposal: log(entry("push_up", 10, null), entry(null, 5), entry("squat", null)) }).log?.entries)
    .toEqual([{ exerciseId: "push_up", sets: [{ reps: 10 }, {}] }, { exerciseId: "squat", sets: [{}] }]);
  // Named without any set, or taken out by hand.
  expect(run({ type: "maaya", text: "", proposal: log(entry("squat"), { ...entry("push_up"), said: "" }) }).log?.entries)
    .toEqual([{ exerciseId: "squat", sets: [{}] }, { exerciseId: "push_up", sets: [] }]);
});

it("keeps one unclear move when it is told again", () => {
  const burpees = (...reps: number[]) => ({ ...entry(null, ...reps), said: reps.length > 0 ? "burpees" : "Burpee" });
  const open = run({ type: "maaya", text: "", proposal: log(burpees(12)) });
  const again = (more: DraftEntry) => newest(reduce(open, { type: "answered", reply: reply({ propose: log(entry("squat", 9), more) }), told: told() })).card?.proposal;
  expect(again(burpees(15))).toEqual(log(entry("squat", 9), burpees(15)));
  expect(again(burpees())).toEqual(log(entry("squat", 9), burpees(12)));
  expect(again({ ...burpees(5), said: "jumps" })).toEqual(log(entry("squat", 9), { ...burpees(5), said: "jumps" }, burpees(12)));
});

it("opens no card for a workout that was saved meanwhile", () => {
  const open = run({ type: "maaya", text: "", proposal: log(entry("squat", 10)) }, { type: "said", words: "the last one was 7" });
  const late: TalkEvent = { type: "answered", reply: reply({ propose: log(entry("squat", 7)) }), told: told() };
  const save: TalkEvent = { type: "card", id: 1, state: "done" };
  // The save was faster, or the answer.
  for (const state of [[save, late], [late, save]].map((events) => events.reduce(reduce, open))) {
    expect(state.turns.some(({ card }) => card?.state === "open")).toBe(false);
    expect(state.turns[0]!.card?.state).toBe("done");
    expect(state.log).toBeNull();
    expect(newest(state).text).toBe("Your workout was saved already, without this change.");
  }
});

it("does not take another move for a set of the card without the model", () => {
  const open = run({ type: "maaya", text: "", proposal: log(entry("squat", 10, 10, 7)) });
  const say = (words: string, said: string) => reduce(open, { type: "answered", reply: reply({ isDown: true }), told: told({ words, draft: draft({ ...entry(null, 12), said }) }) });
  for (const [words, said] of [["Actually I also did burpees 12", "burpees"], ["first burpees 12", "burpees"], ["sorry, also 12", "it"]] as const) {
    const next = say(words, said);
    expect(next.log?.entries).toEqual([{ exerciseId: "squat", sets: [{ reps: 10 }, { reps: 10 }, { reps: 7 }] }]);
    expect(next.unknown).toMatchObject([{ said, sets: [{ reps: 12 }] }]);
  }
  expect(say("sorry, the last one was 12", "the last one").log?.entries).toEqual([{ exerciseId: "squat", sets: [{ reps: 10 }, { reps: 10 }, { reps: 12 }] }]);
});

it("hears a clear no to the question about pain, and a yes only opens it", () => {
  const asked = run({ type: "answered", reply: reply({ say: "Did something hurt?", askPain: "knee" }), told: told() });
  for (const words of ["No.", "no, nothing hurts", "Nope, I'm fine", "nahi", "Nothing hurts"]) expect(painAnswerIn(words, asked)).toBe("no");
  expect(painAnswerIn("Yes", asked)).toBe("yes");
  for (const words of ["no, my knee hurts", "no, it hurts", "it hurts, no", "no, the last one was 7", "no, not good", "no pain, only in my knee", "I'm fine", "no?"]) expect(painAnswerIn(words, asked)).toBeNull();
  // After another question a bare no belongs to that one.
  const other = reduce(asked, { type: "maaya", text: "Shall I move it?" });
  expect(["no", "yes", "nothing hurts"].map((words) => painAnswerIn(words, other))).toEqual([null, null, "no"]);
  expect(painAnswerIn("no", START)).toBeNull();
});

it("asks about pain and shows no card", () => {
  const asked = run({ type: "answered", reply: reply({ askPain: "knee" }), told: told({ draft: draft(entry("push_up", 10)) }) });
  expect(asked.ask).toMatchObject({ guess: "knee", told: { words: "push-ups 10" } });
  expect(newest(asked).card).toBeUndefined();
  expect(run({ type: "answered", reply: reply({ askPain: "somewhere" }), told: told() }).ask?.guess).toBeNull();
  expect(reduce(asked, { type: "painAnswered" }).ask).toBeNull();
});

it("puts the sets of yesterday on the card of yesterday", () => {
  const yesterday = told({ words: "Yesterday I did 10 push-ups", draft: draft(entry("push_up", 10)), workoutId: "today" });
  const answered = run({ type: "answered", reply: reply({ propose: { kind: "log", workoutId: "w0", entries: [entry("push_up", 10)], felt: null } }), told: yesterday });
  expect(newest(answered).card?.proposal).toEqual({ kind: "log", workoutId: "w0", entries: [entry("push_up", 10)], felt: null });
  expect(answered.log?.workoutId).toBe("w0");
  // Also without an answer of the model.
  expect(forDay(yesterday, null, "w0")).toMatchObject({ workoutId: "w0", draft: yesterday.draft });
  expect(forDay(yesterday, null, null).draft).toBeNull();
  expect(forDay(yesterday, "w0", "w0")).toBe(yesterday);
  const today = told({ draft: draft(entry("push_up", 10)) });
  expect(forDay(today, null, "w0")).toBe(today);
});

it("greets without touching the microphone, and before words that came first", () => {
  const hello: TalkEvent = { type: "greeting", text: "Hi Asha." };
  expect(run({ type: "step", step: "recording" }, hello)).toMatchObject({ step: "recording", turns: [{ text: "Hi Asha." }] });
  expect(run({ type: "step", step: "recording" }, { type: "maaya", text: "Saved." }).step).toBe("recording");
  const late = run({ type: "said", words: "Hello" }, hello);
  expect(late).toMatchObject({ step: "thinking", turns: [{ text: "Hi Asha." }, { text: "Hello" }] });
  expect(new Set(late.turns.map(({ id }) => id)).size).toBe(2);
});

it("keeps the question about pain, and the sets told with it, while other words are answered", () => {
  const asked = run({ type: "answered", reply: reply({ askPain: "knee" }), told: told({ words: "10 push-ups, my knee hurts", draft: draft(entry("push_up", 10)) }) });
  const other = reduce(asked, { type: "answered", reply: reply(), told: told({ words: "What is next?" }) });
  expect(other.ask).toBe(asked.ask);
  const again = reduce(other, { type: "answered", reply: reply({ askPain: "somewhere" }), told: told({ words: "It hurts" }) });
  expect(again.ask).toMatchObject({ guess: "knee", told: { words: "10 push-ups, my knee hurts ; It hurts", draft: { entries: [{ exerciseId: "push_up" }] }, workoutId: "w1" } });
});

it("never asks about pain again for words that were answered with no", () => {
  const no = run({ type: "answered", isAsked: true, reply: reply({ say: "Did something hurt?", askPain: "knee" }), told: told() });
  expect(no.ask).toBeNull();
  expect(newest(no).text).toBe("Good that nothing hurts. What do you want to do now?");
  const withSets = run({ type: "answered", isAsked: true, reply: reply({ askPain: "knee" }), told: told({ draft: draft(entry("push_up", 10)) }) });
  expect(newest(withSets)).toMatchObject({ text: FIRST_CARD, card: { state: "open" } });
});

it("changes only the set that a correction names, also without the model", () => {
  const open = run({ type: "maaya", text: "", proposal: log(entry("push_up", 10, 10, 10)) });
  const down = reply({ isDown: true, say: "slow" });
  const correct = (state: TalkState, id: string | null) =>
    reduce(state, { type: "answered", reply: down, told: told({ words: "no, the last one was 7", draft: draft({ ...entry(id, 7), said: "the last one" }) }) });
  for (const id of ["push_up", null]) expect(correct(open, id).log?.entries).toEqual([{ exerciseId: "push_up", sets: [{ reps: 10 }, { reps: 10 }, { reps: 7 }] }]);
  // Which of two moves is meant, nobody knows.
  const two = run({ type: "maaya", text: "", proposal: log(entry("push_up", 10, 10), entry("squat", 12)) });
  const unclear = correct(two, null);
  expect(unclear.log).toBe(two.log);
  expect(unclear.turns[0]!.card?.state).toBe("open");
  expect(newest(unclear).text).toContain("I did not understand which move you mean.");
});

it("leaves sets that are not saved open under another card", () => {
  const open = run({ type: "maaya", text: "", proposal: log(entry("push_up", 10)) });
  for (const proposal of [{ kind: "call", call: "pre_workout" }, { kind: "skip", workoutId: "w1" }, { kind: "move", workoutId: "w1", to: { day: "tomorrow", time: "07:00" }, when: "tomorrow at 7:00 AM" }] satisfies Proposal[]) {
    const both = reduce(open, { type: "maaya", text: "Shall I?", proposal });
    expect(both.turns.map(({ card }) => card?.state)).toEqual(["open", "open"]);
    expect(both.log).toBe(open.log);
    expect(reduce(both, { type: "card", id: 2, state: "gone" }).log).toBe(open.log);
    expect(reduce(both, { type: "maaya", text: "", proposal }).turns.map(({ card }) => card?.state)).toEqual(["open", "old", "open"]);
  }
  const long = Array.from({ length: 60 }, (_, i): TalkEvent => ({ type: "said", words: `words ${i}` })).reduce(reduce, open);
  expect(long.turns[0]!.card?.state).toBe("open");
});

it("makes a correction that was told with a pain once the question is answered", () => {
  const open = run({ type: "maaya", text: "", proposal: log(entry("push_up", 10, 10)) });
  const words = told({ words: "the last one was 7 and my knee hurts", draft: draft({ ...entry("push_up", 7), said: "the last one" }) });
  const asked = reduce(open, { type: "answered", reply: reply({ askPain: "knee" }), told: words });
  expect(asked.log).toBe(open.log);
  const byServer = reduce(asked, { type: "reported", reply: reply({ say: "I changed it.", propose: log(entry("push_up", 10, 7)) }), told: words });
  const alone = reduce(asked, { type: "reported", reply: null, told: words });
  for (const state of [byServer, alone]) expect(state.log?.entries).toEqual([{ exerciseId: "push_up", sets: [{ reps: 10 }, { reps: 7 }] }]);
  expect(newest(reduce(asked, { type: "reported", reply: reply(), told: told() })).text).toContain("Thank you for telling me.");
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
  for (const wants of [null, "today"] as const) {
    const resting = greetingOf({ ...home("skipped"), restUntil: "tomorrow at 6:00 PM" }, wants, null, none);
    expect(resting).toEqual({ text: "Hi Asha. You are resting until tomorrow at 6:00 PM, so there is no workout before that. Ask a doctor before you train again.", hasChips: true });
  }
  expect(greetingOf(home("planned"), "today", null, none)).toMatchObject({ text: "Well done, Asha. Tell me what you did.", moves: [{ name: "Squat" }] });
  expect(greetingOf(home("done"), "today", null, none).text).toContain("saved already");
  expect(greetingOf(home(null), "today", null, none).text).toContain("no workout to log today");
  expect(greetingOf(home("planned"), "yesterday", null, none).text).toContain("saved already");
  expect(greetingOf(home(null), "yesterday", { id: "w0", state: "skipped", moves: [] } as unknown as WorkoutView, none).text).toBe("Tell me what you did yesterday.");
  expect(greetingOf(home("in_progress"), "today", null, () => true).proposal).toEqual({ kind: "log", workoutId: "w1", entries: [], felt: null });
});
