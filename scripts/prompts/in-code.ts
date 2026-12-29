import { sarvamDictate } from "@/adapters/sarvam/dictate";
import { sarvamDocuments } from "@/adapters/sarvam/documents";
import { sarvamHearing } from "@/adapters/sarvam/hearing";
import { sarvamLanguageModel } from "@/adapters/sarvam/language-model";
import { sarvamPainSense } from "@/adapters/sarvam/pain-sense";
import { sarvamSpeech } from "@/adapters/sarvam/speech";
import { sarvamTranslate } from "@/adapters/sarvam/translate";
import { ASK_ABOUT_PAIN } from "@/domain/advice";
import { lineFacts, type LineStyle } from "@/domain/coach-line";
import { toWav } from "@/domain/commands";
import { dayName, shortAnswer } from "@/domain/demo";
import type { DocumentKind } from "@/domain/documents";
import { DomainError } from "@/domain/errors";
import { buildFacts, type FirstCallFacts, LOG_IT, nextAfter, type SecondCallFacts, STOPPED } from "@/domain/facts";
import type { FormPage } from "@/domain/form-fields";
import { LANGUAGE_NAMES } from "@/domain/library/names";
import { AREAS, painText } from "@/domain/safety";
import type { Decision, DecisionResult } from "@/domain/schedule";
import { LINES } from "@/domain/script/lines";
import { talkFacts, talkInput } from "@/domain/talk-turn";
import { KITCHENS, type TipFacts, tipFacts, tipInput } from "@/domain/tips";
import type { FoodPreference, LanguageCode, Profile } from "@/domain/types";
import { readUpdate, sayDecided, sayRefused, type UpdateInput } from "@/domain/voice-tools";
import { voiceWords } from "@/domain/voice-ticket";
import { askForAdvice } from "@/services/advice";
import { collectResults, type ResultDeps } from "@/services/call-results";
import { hearCommand } from "@/services/commands";
import { startReading } from "@/services/documents";
import { hearForm, readForm } from "@/services/forms";
import { readAgain, writeLine, writeTips } from "@/services/language";
import { parseVoiceNote } from "@/services/logs";
import { soundsLikePain } from "@/services/pain-sense";
import { talk, type TalkDeps } from "@/services/talk";
import { depsFor, type Sample, sample } from "./sample";
import { block, table } from "./text";

// Everything that our code sends to a model at Sarvam. The words here are written by hand. The prompts are not: each one is
// made by the code that sends it in the app, for an invented person.

export interface Shown {
  title: string;
  /** Sends the prompt the way the app does. */
  work: () => Promise<unknown>;
  /** Shown in full too, instead of only the lines that differ from the first. */
  isWhole?: true;
}

export interface Prompt {
  name: string;
  why: string;
  when: string;
  fills: string;
  back: string;
  /** Where its text comes from. */
  files: string[];
  /** Every place that sends it. A test finds these in the code and compares. */
  places: string[];
  shown: Shown[];
  more?: () => string;
}

const KEY = "no-key";
const model = sarvamLanguageModel(KEY);
const user = { kind: "user", userId: "sample" } as const;
const before = sample("pre_workout");
const after = sample("post_workout");
const short = sample("post_workout", "after_abs_day");

const inEnglish: Sample = { ...before, doc: { ...before.doc, profile: { ...before.doc.profile!, language: { code: "en", mix: false } } } };

const lineFor = (style: LineStyle) => () => writeLine(model, lineFacts(before.doc, before.ctx, before.call)!.facts, style);
const factsOf = ({ doc, ctx, call }: Sample): TipFacts => tipFacts(doc, ctx, call)!.facts;
const tipsFor = (facts: TipFacts, changes: Partial<TipFacts> = {}) => () => writeTips(model, { ...facts, ...changes });
const HEARD_BEFORE = { food: ["roasted chana"], stretches: ["shoulder circles"] };

const wordsFor = (one: Sample) => () => {
  const deps = { ...depsFor(one), model, results: () => null, usage: {} } as unknown as ResultDeps;
  const words = [{ who: "coach", text: "How are you after the workout?" }, { who: "you", text: "Tired. It was hard today." }] as const;
  return collectResults(deps, { userId: one.doc.userId, callId: one.call.id, words });
};

/** Senses nothing, so that only the prompt of the entry itself is shown. */
const noSigns = { signsIn: async () => ({ pain: 0, faint: 0 }) };

const askTalk = () => {
  const deps: TalkDeps = {
    ...depsFor(before), model, painSense: noSigns, lines: { sign: () => "", isOurs: () => true }, voices: ["en-IN"],
  };
  return talk(deps, user, { words: "What is the plan for today?", history: [], workoutId: null, log: null, painAsked: false });
};
/** Only what is said and the open card differ from one turn to the next. */
const correction = (): string => {
  const { open_log, history, words } = JSON.parse(talkInput(talkFacts(before.doc, before.ctx.now, before.workout, ""), {
    words: "No, the last one was 7", history: [{ who: "you", text: "Squats 10, 10 and 8" }, { who: "maaya", text: "Here is what I heard. Is this right?" }], painAsked: false,
    log: { workoutId: before.workout.id, felt: null, entries: [{ exerciseId: "squat", sets: [{ reps: 10 }, { reps: 10 }, { reps: 8 }] }] },
  })) as Record<string, unknown>;
  return block(JSON.stringify({ open_log, history, words }), "json");
};

const PDF = new TextEncoder().encode("%PDF-1.4");
const pageFor = (kind: DocumentKind) => () => startReading(
  { ...depsFor(before), reader: sarvamDocuments(KEY) }, user, { bytes: PDF, type: "application/pdf", kind }, { name: "sample", most: 1 },
);

type Fact = keyof FirstCallFacts | keyof SecondCallFacts;
const FACTS: Record<Fact, string> = {
  user_name: "The first name, cleaned: only letters, at most three words",
  local_now: "The day and the time where the person lives",
  language_style: "How to speak. All wordings are below",
  last_status: "How the workout before this one ended",
  last_summary: "What was done in it. When Sarvam 105B wrote a sentence about it that passed our check, that sentence follows after \"Say:\"",
  today_plan: "The moves of the workout, with sets and reps",
  today_start: "When it starts",
  form_point: "What the camera saw in this very workout. none when no set was counted by it",
  form_cue: "How to fix it",
  form_trend: "new, same, improving or fixed, or none",
  meal_tip: "How the person eats, then up to three food ideas from Sarvam 105B",
  stretch_tip: "Up to three warm-up ideas from Sarvam 105B",
  workout_status: "done, skipped, not_logged or stopped early. none when a pain report closed it before it began",
  workout_summary: "What was logged today",
  next_plan: "The moves of the next workout",
  next_start: "When the next workout starts",
  recovery_tip: "Up to three ideas for stretching and rest from Sarvam 105B",
  call_style: "save when nothing is logged yet and Maaya may save it, short for the sample person of the short call, normal for everybody else",
  day_name: "The name of today in the person's own plan",
  short_answer: "What Maaya says in a call with the style short or save when the tool does not answer",
};
const TIPS = { eats: "<how the person eats>", food: ["<a food idea>"], stretches: ["<a stretching idea>"] };

function factTable(one: Sample): string {
  const facts = buildFacts(one.doc, one.ctx, one.call, one.call.kind === "pre_workout" ? "<the sentence of Sarvam 105B>" : "", TIPS);
  return table(["Variable", "What it is", "Example"], Object.entries(facts).map(([name, value]) => [`\`${name}\``, FACTS[name as Fact], value]));
}

/** Every greeting there is, by going through all moments, languages and turns. */
function greetings(): string {
  const pre = buildFacts(before.doc, before.ctx, before.call) as FirstCallFacts;
  const post = buildFacts(after.doc, after.ctx, after.call) as SecondCallFacts;
  const moments: [string, FirstCallFacts | SecondCallFacts][] = [
    ["Before a workout", pre], ["After a workout that is done", { ...post, workout_status: "done" }],
    ["On a day without a workout", { ...post, workout_status: "not_logged" }], ["After a workout that pain ended", { ...post, workout_status: STOPPED }],
    ["After a workout that is not logged, when Maaya can save it", { ...post, workout_status: "not_logged", call_style: "save" }],
    ["The short call", { ...post, call_style: "short", day_name: "abs day" }],
  ];
  const rows = moments.flatMap(([moment, facts]) => (["en", "ta", "hi"] as LanguageCode[]).flatMap((code) =>
    [...new Set(Array.from({ length: 12 }, (_, turn) => voiceWords(facts, code, turn).greeting))].map((greeting) => [moment, LANGUAGE_NAMES[code], greeting])));
  return table(["Moment", "Language", "Greeting"], rows);
}

function languageStyles(): string {
  const styleOf = (language: Profile["language"]) => buildFacts({ ...before.doc, profile: { ...before.doc.profile!, language } }, before.ctx, before.call).language_style;
  const codes = Object.keys(LANGUAGE_NAMES) as LanguageCode[];
  return table(["Language", "Not mixed", "Mixed with English"], codes.map((code) => [LANGUAGE_NAMES[code], styleOf({ code, mix: false }), styleOf({ code, mix: true })]));
}

const asked = (input: UpdateInput): string => {
  const read = readUpdate(input);
  return "ask" in read ? read.ask : "";
};
const refused = (code: DomainError["code"], details?: Record<string, unknown>, inMinutes = 5): string =>
  sayRefused(new DomainError(code, details), { action: "move", to: { inMinutes } })?.say ?? "";

function toolAnswers(): string {
  const to = "tomorrow at 7:00 PM";
  const other = { when: "Friday at 7:00 PM" } as NonNullable<DecisionResult["shifted"]>;
  const decided = (action: Decision["action"], more: Partial<DecisionResult> = {}) => sayDecided(action, { when: to, ...more } as DecisionResult).say;
  const { doc, ctx, workout } = short;
  return table(["Tool", "When", "What we answer"], [
    ["update_workout", "The time stays", decided("confirm")], ["update_workout", "Moved", decided("move")],
    ["update_workout", "Moved, and another workout moves too", decided("move", { shifted: other })],
    ["update_workout", "Moved, and another workout has no free day", decided("move", { dropped: other })],
    ["update_workout", "No workout", decided("skip")], ["update_workout", "The time is not clear", asked({ action: "move" })],
    ["update_workout", "Today, but no time", asked({ action: "move", day: "today" })],
    ["update_workout", "The time is over", refused("TIME_PAST")], ["update_workout", "The time is over, and another one fits", refused("TIME_PAST", { suggestion: to })],
    ["update_workout", "Too soon", refused("TIME_RANGE", undefined, 1)], ["update_workout", "Too far away", refused("TIME_RANGE", undefined, 10_000)],
    ["update_workout", "After an urgent pain report", refused("RESTING", { until: to })], ["update_workout", "The workout is over", refused("WORKOUT_CLOSED")],
    ["update_workout, save_and_advise", "It could not be saved", refused("CONFLICT")],
    ["report_pain", "Urgent", painText("other", true)], ["report_pain", "A part of the body that we know", painText(AREAS.find((area) => area === "knee")!, false)],
    ["report_pain", "Another part", painText("other", false)], ["save_and_advise", "Something may hurt", ASK_ABOUT_PAIN],
    ["save_and_advise", "No number was understood, and nothing is saved. Our answer about rest and the next workout follows", LOG_IT],
    ["save_and_advise", "Saved. In the style save it begins with \"Your sets are saved.\" The first sentence is from Sarvam 105B when it passes our check", shortAnswer(doc, nextAfter(doc, ctx, workout), ctx)],
  ]);
}

/** The words in the input that our code chooses from a list. */
function tipWords(): string {
  const facts = factsOf(before);
  const input = (changes: Partial<TipFacts>) => JSON.parse(tipInput({ ...facts, ...changes })) as Record<string, unknown>;
  const foods: FoodPreference[] = ["none", "veg", "egg", "vegan", "non_veg"];
  return table(["Field", "For", "Words"], [
    ...foods.map((food) => ["`food_preference`", food, String(input({ food }).food_preference)]),
    ...[30, 90, 180].map((minutes) => ["`time_to_eat`", `${minutes} minutes before`, String(input({ minutes }).time_to_eat)]),
    ["`time_to_eat`", "after the workout", String(input({ when: "after" }).time_to_eat)],
    ["`parts_used`", AREAS.join(", "), (input({ uses: [...AREAS] }).parts_used as string[]).join(", ")],
    ["`one_from`", "in turn", KITCHENS.join("; ")],
  ]);
}

const readPageOf = (page: FormPage, words: string) => () => readForm({ ...depsFor(before), model }, user, { page, words, timeZone: "Asia/Kolkata" });

const CHECKED_JSON = "JSON. A reply in another shape, or one that comes too late, is thrown away.";

export const PROMPTS: Prompt[] = [
  {
    name: "What the voice agent knows at the start of a call",
    why: "The instructions at Sarvam are the same for everybody. This is what makes the call about one person: the greeting, and the values that Sarvam puts in the place of the `{{names}}`.",
    when: "Each time somebody answers a live call. The browser sends it as the line opens.",
    fills: "All of it is made from the saved plan and log. Weight, height, waist, injuries, notes and the user ID are never sent. The call starts in Tamil or Hindi for those who chose it, and in English for everybody else. `call_token` goes along too: a one-time key that lets the agent's tools save something for this call only.",
    back: "The conversation. Sarvam sends the words of every sentence except the greeting, so the app shows the greeting by itself.",
    files: ["src/domain/facts.ts", "src/domain/voice-ticket.ts", "src/domain/demo.ts"],
    places: ["src/live/engines/voice-agent.ts new ConversationAgent"],
    shown: [],
    more: () => [
      "**The greeting.** In English there are several, and they take turns.", greetings(),
      "**`language_style`**", languageStyles(),
      "**Before a workout**", factTable(before), "**After a workout**", factTable(after), "**The short call after a workout**", factTable(short),
    ].join("\n\n"),
  },
  {
    name: "What our tools answer the voice agent",
    why: "When the agent uses a tool, our answer tells it what was saved and what to say. So these sentences steer the call like a prompt.",
    when: "During a live call, each time the agent uses a tool.",
    fills: "Days, times and parts of the body.",
    back: "The agent says it. The words about pain are fixed, and the agent must say them exactly.",
    files: ["src/domain/voice-tools.ts", "src/domain/safety.ts", "src/domain/advice.ts", "src/domain/demo.ts"],
    places: [],
    shown: [],
    more: toolAnswers,
  },
  {
    name: "The sentence about the last workout",
    why: "One warm sentence about the last workout, so that Maaya does not begin every call with the same words.",
    when: "While the phone rings, before a workout. People who do not use English get it twice: in their language for the live call, and in English for the short call.",
    fills: "The day, the moves, the numbers of the first move and how it felt. No name and nothing that a person typed.",
    back: `${CHECKED_JSON} Then our own check: only the day, moves and numbers of the facts, no health words, no advice, the right script. If anything is wrong, Maaya says fixed words instead.`,
    files: ["src/domain/coach-line.ts", "src/services/language.ts"],
    places: ["src/services/language.ts ask \"coach-line\""],
    shown: [
      { title: "English", work: lineFor("en") }, { title: "Tamil", work: lineFor("ta") }, { title: "Tamil mixed with English", work: lineFor("ta_mix") },
      { title: "Hindi", work: lineFor("hi") }, { title: "Hindi mixed with English", work: lineFor("hi_mix") },
    ],
  },
  {
    name: "Ideas for food and stretching",
    why: "A few ideas that fit this workout, this hour and how the person eats.",
    when: "While the phone rings, before and after a workout. Asked a second time when a topic is missing.",
    fills: "The clock, the moves, the food preference, and what the person has heard in the last calls. Injuries are not sent: our code takes out the stretches that do not fit them.",
    back: "JSON in a shape that only the rules ask for. Each idea is checked: the food preference, no health claims, no amounts, no risky moves. One idea with a serious problem removes its whole topic, and Maaya then leaves it out.",
    files: ["src/domain/tips.ts", "src/services/language.ts"],
    places: ["src/services/language.ts ask \"tips\""],
    shown: [
      { title: "Less than an hour before a workout", work: tipsFor(factsOf(before), { startsAt: "8:00 PM", minutes: 30 }) }, { title: "Longer before a workout", work: tipsFor(factsOf(before), { startsAt: "9:00 PM", minutes: 90 }) },
      { title: "After a workout", work: tipsFor(factsOf(after)) }, { title: "When the person has heard some ideas before", work: tipsFor(factsOf(before), { startsAt: "8:00 PM", minutes: 30, recent: HEARD_BEFORE }) },
    ],
    more: () => ["**Words that the input can have**", tipWords()].join("\n\n"),
  },
  {
    name: "The short call: the log and how to rest",
    why: "Turns what the person told on the phone into sets and reps, and writes one sentence on how to rest.",
    when: "In a call after a workout that has no numbers yet, when the agent uses the tool `save_and_advise`.",
    fills: "The day, whether the evening is still to come, the planned moves, and the person's own words about the sets and the feeling.",
    back: `${CHECKED_JSON} Only numbers that were really said are kept. The sentence must be about rest alone. Otherwise Maaya says a fixed one. When something may hurt, nothing is saved and Maaya asks about it.`,
    files: ["src/domain/advice.ts", "src/domain/second-reading.ts", "src/services/advice.ts"],
    places: ["src/services/advice.ts ask \"advice\""],
    shown: [{ title: "After abs day", work: () => askForAdvice(model, { sets: "three sets of 15 crunches and three planks of 30 seconds", feeling: "tired but good" }, short.workout, { day: dayName(short.doc, short.workout) }) }],
  },
  {
    name: "Reading the words of a call",
    why: "Finds how the workout felt, or whether something hurts, when the voice agent's own notes did not come.",
    when: "After a live call, and only when both other ways gave nothing: the agent's tool, and asking Sarvam for its notes.",
    fills: "The words of the call. They are never saved.",
    back: `${CHECKED_JSON} It only fills gaps, and never moves a workout.`,
    files: ["src/domain/call-words.ts", "src/services/call-results.ts"],
    places: ["src/services/call-results.ts ask \"call-words\""],
    shown: [{ title: "After a workout", work: wordsFor(after) }, { title: "Before a workout", work: wordsFor(before) }],
  },
  {
    name: "One turn of the chat",
    why: "Lets people talk with Maaya at any time: tell their sets, ask about today, or move the workout.",
    when: "Each time somebody says something in the chat. When the words are on our list for pain, no model is asked.",
    fills: "The day, the plan, the last and the next workout, the first name, the last 8 bubbles, the sets on the open card, and what the person just said. Weight, height, waist, date of birth, place, injuries, notes and the user ID are never sent.",
    back: `${CHECKED_JSON} A sentence is only shown without words about health, without a number that nobody said, and when it does not claim that something is done. Sets, a new time, a skip or a call become a card, and only the tap of the person saves it. For those, our code says fixed words.`,
    files: ["src/domain/talk-turn.ts", "src/domain/second-reading.ts", "src/services/talk.ts"],
    places: ["src/services/talk.ts ask \"talk\""],
    shown: [{ title: "A question", work: askTalk }],
    more: () => ["**These parts of the input when a card is open**", correction()].join("\n\n"),
  },
  {
    name: "Reading a workout note again",
    why: "A second, careful reading of a note, to find what the first one missed.",
    when: "After somebody spoke a note about a workout, behind the page. For a typed note somebody waits, so there the model does not think first.",
    fills: "Only the note itself.",
    back: "JSON in a shape that only the rules ask for. Numbers and moves that are not in the note are removed. What is left is compared with the first reading or shown as a question. It never fills the log by itself.",
    files: ["src/domain/second-reading.ts", "src/services/language.ts"],
    places: ["src/services/language.ts ask \"note\"", "src/services/language.ts ask \"typed-note\""],
    shown: [{ title: "A note", work: () => readAgain(model, "Three sets of squats, 12 each. It was hard.", []) }],
  },
  {
    name: "Writing down a spoken note",
    why: "Turns a recording into words, and the words into a draft of the log.",
    when: "When somebody speaks a note after a workout, or speaks in the chat.",
    fills: "The recording, the language of the person (`auto` for those who mix), and the names of today's moves as `vocabulary`.",
    back: "The words, and one text made by the rules. That text must be JSON. Everything lands in a form that the person checks before it is saved.",
    files: ["src/domain/voice-note.ts", "src/adapters/sarvam/dictate.ts"],
    places: ["src/services/logs.ts listen", "src/services/talk.ts listen"],
    shown: [{ title: "A recording", work: () => parseVoiceNote({ ...depsFor(before), dictate: sarvamDictate(KEY) }, user, { workoutId: before.workout.id, audio: new Uint8Array(1), type: "audio/webm" }) }],
  },
  {
    name: "Hearing commands in a workout",
    why: "Lets people say \"done\" or \"stop\" while the phone lies on the floor.",
    when: "In a workout with the microphone switched on, for each short piece of speech.",
    fills: "The sound. The language to listen for, and the words to expect, `keyterms`. Both follow the language of the person: Tamil, Hindi, or English for all others.",
    back: "The words. Only a known command counts, and any word for pain leads to a question. Words that no list knows go to the model that senses pain. The words are not saved.",
    files: ["src/domain/commands.ts", "src/adapters/sarvam/hearing.ts"],
    places: ["src/services/commands.ts hear"],
    shown: [{ title: "A piece of speech from somebody who chose Tamil", work: () => hearCommand({ ...depsFor(before), painSense: noSigns, hearing: sarvamHearing(KEY) }, user, { workoutId: before.workout.id, audio: toWav(new Float32Array(160)) }) },
      { title: "A piece of speech from somebody who chose English", isWhole: true, work: () => hearCommand({ ...depsFor(inEnglish), painSense: noSigns, hearing: sarvamHearing(KEY) }, user, { workoutId: inEnglish.workout.id, audio: toWav(new Float32Array(160)) }) }],
  },
  {
    name: "Hearing answers in the setup",
    why: "Lets people talk instead of typing when they set up the app.",
    when: "While the listening panel is open on a page of the setup, for each piece of speech up to 12 seconds.",
    fills: "The sound. The language that the person chose, and the words to expect, `keyterms`, which are always the same.",
    back: "The words. They are shown to the person and read by the next prompt. They are not saved.",
    files: ["src/domain/spoken-form.ts", "src/adapters/sarvam/hearing.ts"],
    places: ["src/services/forms.ts hear"],
    shown: [{ title: "A piece of speech in Tamil", work: () => hearForm({ ...depsFor(before), hearing: sarvamHearing(KEY) }, user, { lang: "ta", audio: toWav(new Float32Array(160)) }) }],
  },
  {
    name: "Filling in the setup from speech",
    why: "Turns what a person said into the fields of one page of the setup.",
    when: "After each piece of speech on that page. Words about chest pain or fainting are not sent: the app shows its fixed advice at once.",
    fills: "Today's date, and all words since the panel was opened, at most 600 letters. Nothing from the saved profile.",
    back: `${CHECKED_JSON} Our code checks each value: numbers must have been said, dates must be real, and only known choices count. What fails is left out. The person sees the rest in the form and saves it.`,
    files: ["src/domain/spoken-form.ts", "src/services/forms.ts"],
    places: ["src/services/forms.ts ask \"spoken-form\""],
    shown: [
      { title: "About you", work: readPageOf("about", "I am Asha, born 5 May 98, no, the 6th. I live in Madurai.") },
      { title: "Your body", work: readPageOf("body", "5 foot 4 and sixty kilos"), isWhole: true },
      { title: "Your training", work: readPageOf("training", "Tamil with English. I am new, I have a mat, and nothing hurts."), isWhole: true },
      { title: "Your times", work: readPageOf("times", "7 in the evening, call me half an hour before, Sunday is my rest day"), isWhole: true },
    ],
  },
  {
    name: "Reading a page",
    why: "Copies body measurements or a workout plan from a photo or a PDF.",
    when: "When somebody uploads a page and has allowed it.",
    fills: "The file and the language of the person. The descriptions in the `schema` are the prompt: they name the only fields that are asked for.",
    back: "The copied fields, with how sure the service is of each. Our code reads units and dates, refuses what is out of range, and fills a form that the person checks.",
    files: ["src/domain/documents.ts", "src/adapters/sarvam/documents.ts"],
    places: ["src/services/documents.ts start"],
    shown: [{ title: "Body measurements", work: pageFor("measurements") }, { title: "A workout plan", work: pageFor("plan"), isWhole: true }, { title: "Sets that were done", work: pageFor("log"), isWhole: true }],
  },
  {
    name: "Noticing pain in words",
    why: "Notices pain or nearly fainting in words that our own list does not know.",
    when: "When a note, a message in the chat, or something said in a workout has none of the words on our list. Not for ordinary effort in a workout, such as \"my legs are burning\".",
    fills: "The words, as `state`.",
    back: "Two numbers from 0 to 1 and no words. Above our limits, or for a note without an answer in time, the app asks \"Did something hurt?\" or opens the pain questions. It never says that nothing hurts.",
    files: ["src/adapters/sarvam/pain-sense.ts", "src/services/pain-sense.ts"],
    places: ["src/services/pain-sense.ts signsIn", "src/services/pain-sense.ts signsIn"],
    shown: [{ title: "A note", work: () => soundsLikePain({ ...depsFor(before), painSense: sarvamPainSense(KEY) }, user, "Woke up on the mat") }],
  },
  {
    name: "Speaking a line",
    why: "Gives Maaya a voice in the short scripted call, when no live call is possible, and in the chat.",
    when: "For each line of a scripted call, and for each answer in the chat.",
    fills: "The line. There is no instruction beside it: the model says the text as it is. The lines of the call are in `src/domain/script/lines.ts`.",
    back: "A sound file. Without one, the page shows the words.",
    files: ["src/adapters/sarvam/speech.ts", "src/adapters/sarvam/voices.ts"],
    places: ["src/services/calls.ts speak", "src/services/talk.ts speak"],
    shown: [{ title: "A line", work: () => sarvamSpeech(KEY).speak({ text: LINES.hello("Asha"), lang: "en-IN" }) }],
  },
  {
    name: "Translating how to do a move",
    why: "Our own texts about the moves in the languages of India.",
    when: "In a workout, when somebody who chose Bengali, Marathi, Gujarati, Punjabi, Odia or Assamese taps \"Show in …\". For Tamil, Hindi, Telugu, Kannada and Malayalam somebody runs `pnpm translate:moves`, reads the result and commits it.",
    fills: "Our fixed texts, never a word of the person. Names of moves are hidden before and put back after. When a reply is not polite enough, the script asks again with \"Please\" in front and takes that word out again.",
    back: "The translation. Our check looks at the script, the names, the joints and the numbers. What does not pass stays in English.",
    files: ["src/services/steps.ts", "src/adapters/sarvam/translate.ts", "scripts/translate-moves.ts", "scripts/plain-english.ts"],
    places: ["src/services/steps.ts translate", "src/server/steps.ts sarvamTranslate", "scripts/translate-moves.ts sarvamTranslate"],
    shown: [{ title: "A text", work: () => sarvamTranslate(KEY)("Keep your back straight.", "ta") }],
  },
];

/** Scripts that send the prompts above, or a made-up sentence, to try the real services. Somebody runs them by hand. */
export const BY_HAND: { command: string; what: string; places: string[] }[] = [
  { command: "pnpm sarvam:check", what: "One small request to each service. It speaks \"Hi, this is a short test. Three sets of ten squats.\" and listens to it again.",
    places: ["speak", "listen", "hear", "start", "signsIn"].map((method) => `scripts/sarvam-check.ts ${method}`) },
  { command: "pnpm sarvam:llm", what: "Invented notes and facts, with the prompts for the last workout and for reading a note again.", places: ["scripts/sarvam-llm.ts ask", "scripts/sarvam-llm.ts ask"] },
  { command: "pnpm sarvam:tips", what: "Invented workouts, with the prompt for ideas.", places: ["scripts/coach-tips.ts ask"] },
  { command: "pnpm sarvam:notes", what: "Invented notes, with the questions about pain.", places: ["scripts/pain-notes.ts signsIn"] },
  { command: "pnpm voice:calls", what: "Speaks a few invented sentences into a real call.", places: ["scripts/live-calls.ts speak"] },
];
