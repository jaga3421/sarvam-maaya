import { z } from "zod";
import type { DayMark } from "@/domain/progress";
import type { DecisionResult } from "@/domain/schedule";
import type {
  BodyArea, CallKind, CallState, EngineKind, FaultCode, Felt, Id, Instant, LanguageCode, LocalDate, MistakeState, PushUpVariant, SetSource, Workout, WorkoutState,
  WorkoutType,
} from "@/domain/types";
import { Area, FeltAnswer } from "./basics";
import type { Script } from "./script";

export interface MoveView {
  exerciseId: string; name: string; variant?: PushUpVariant; sets: number; reps?: number; holdSeconds?: number;
  eachSide: boolean; weightKg?: number; /** It is done with a weight, also when nobody has told which one. */ hasWeight?: true; steps: string[]; cue: string;
  /** The same in the language of the person. Missing when a part of it has no translation. */
  own?: { steps: string[]; cue: string };
  formCheck: "available" | "not_yet" | "off";     // off: not a beginner
}
export interface WorkoutCard {
  id: Id; date: LocalDate; startAt: Instant; when: string; state: WorkoutState; type: WorkoutType;
  /** What the person calls this day of their own plan, such as "Push day". */
  name?: string;
  /** From the person's own plan, not Maaya's. */
  isOwn?: true;
  /** A yoga day between the others, for somebody whose main goal is not to move more freely. */
  isEasy?: true;
  moves: { name: string; target: string }[];      // target: "2 × 10", "2 × 15 s each side"
}
export interface WorkoutView extends WorkoutCard {
  items: MoveView[]; virtualPt: boolean;
  /** The one mistake to work on, from the last time that this move was done. `point` says what went wrong in the latest checked set, `rate` how often. */
  focus?: { exerciseId: string; fault: FaultCode; cue: string; point: string; state: MistakeState; rate: number; own?: { cue: string; point: string } };
  /** The language of every `own` here. `isChecked`: a speaker has read the translations. */
  ownLanguage?: { code: LanguageCode; name: string; isChecked: boolean; /** Not prepared: the page asks for the steps of a move. */ isLive?: true };
  restSeconds: number;
  reason?: Workout["reason"];                     // why it was closed
  sets: { id: Id; exerciseId: string; source: SetSource; reps?: number; holdSeconds?: number; weightKg?: number; faultyReps: Partial<Record<FaultCode, number>> }[];
  leftOut: { name: string; why: string }[];       // "Needs dumbbells", "You told us your knee hurts"
}
export interface CallCard {
  id: Id; kind: CallKind; state: CallState; engine?: EngineKind; workout: WorkoutCard; ringEndsAt?: Instant;
  /** Set while it rings and only by /live and /calls/active: answering now can start a live call, so ask for the microphone. */
  usesMic?: true;
  /** What was reported in this call: an urgent one while its rest lasts, another one only while the call runs. */
  pain?: { area: BodyArea; urgent: boolean };
}
export interface DayTile {
  /** `planned` on a day before today: not logged yet. */
  date: LocalDate; mark: DayMark;
  /** Of that day's workout, when there was one. */
  type?: WorkoutType; name?: string;
  /** From the log, or from the sets that arrived before it, with amounts such as "2 sets of 10 with 8 kg". Missing without a set. */
  did?: { name: string; amounts: string }[];
  felt?: Felt;
  /** What the person wrote about it. */
  note?: string;
  /** A pain report closed that day's workout before it began. */
  isHurt?: true;
  /** It is done, without the move that hurt. */
  leftOut?: true;
  /** It is done, but not every planned move was. */
  partly?: Partly;
}
export interface Partly { done: number; of: number }
/** The workout can also be one that is over. `movedTo`: the person moved it away, such as to "tomorrow". `isHurt`, `leftOut`, `partly`, `did` and `note` as above. */
export interface DayPlan { date: LocalDate; mark: DayMark; workout: WorkoutCard | null; movedTo?: string; isHurt?: true; leftOut?: true; partly?: Partly; did?: DayTile["did"]; note?: string }
/** `clock` is such as "6:30 PM". */
export interface CallTime { at: Instant; clock: string; state: "planned" | "over" | "done" }
export interface HomeView {
  serverNow: Instant; timeZone: string; displayName: string; demo: boolean;
  next: WorkoutCard | null; upcoming: WorkoutCard[];
  /** How to do each move of the workouts here, by its name. The steps are for what the person has at home. */
  howTo: { moves: Record<string, Pick<MoveView, "steps" | "cue" | "own">>; /** Of every `own` in it. */ ownLanguage?: WorkoutView["ownLanguage"] };
  /** For the sample person whose call after the workout is short: the day that is done, and what its log holds. */
  /** The workout of today has begun or is due, and nothing of it is saved: the coach can ring and save it. */
  canTell?: true;
  shortCall?: { name: string; logged: { name: string; amounts: string }[] };
  streak: { current: number; best: number };
  /** The last seven days, oldest first. */
  days: DayTile[];
  /** The days before those, oldest first, from the start of last month or from the first workout. */
  past: DayTile[];
  plan: { today: DayPlan; tomorrow: DayPlan };
  /** What is planned for today's workout, also without the consent to calls. */
  callTimes: { before: CallTime | null; after: CallTime | null };
  tourSeen: boolean;
  week: { done: number; goal: number; days: { date: LocalDate; mark: DayMark }[] };
  insight: { text: string; trend: MistakeState | "none" };
  /**
   * The workout of yesterday when nobody confirmed it. Without sets the server took it for skipped, and only the sets
   * on the device can say otherwise.
   */
  toConfirm: { id: Id; hasSets: boolean } | null;
  /** The end of the 24 hours of rest after an urgent report, such as "tomorrow at 3:00 PM". */
  restUntil: string | null; hasInjury: boolean;
  /** When the last ring went unanswered, such as "today at 7:05 PM". Only today, and only while it still matters. */
  missedCall: string | null;
  activeCall: CallCard | null; pushReady: boolean; callsConsent: boolean;
}
/** `urgentCallId`: the coach saved an urgent report in that call, so the page shows the fixed advice, once. */
export interface ActiveCall { call: CallCard | null; urgentCallId: Id | null }
export interface LiveView { call: CallCard | null; workout: WorkoutView | null; show: "incoming" | "call" | "workout" | "idle"; restUntil: string | null; toConfirm: WorkoutView | null }

export interface Line {
  display: string;                 // shown on screen
  speech: string;                  // sent to text to speech
  lang: string;                    // speech code, such as en-IN
  sig: string;                     // proves that our server wrote this line
}

/** What the browser gets when a call is answered. press_to_talk joins this type only if it is ever built. */
export type CallTicket = {
  callId: Id; kind: CallKind; maxSeconds: number;
  fallbackReason?: "mic" | "daily" | "app_day" | "build" | "live" | "off" | "failed";
} & ({
  engine: "voice_agent";
  agent: {
    slot: "pre" | "post" | "any"; version: number;
    userIdentifier: Id;                              // the call's ID, never the user's
    languageName: string; greeting: string; variables: Record<string, string>; callToken: string;
  };
} | { engine: "scripted"; /** The one the person has chosen. The script itself is in English. */ language: LanguageCode; script: Script; /** The ideas for food and stretches are still being written: ask for them. */ ideasLater?: true });
export type VoiceTicket = Extract<CallTicket, { engine: "voice_agent" }>;

/** The steps of the short call that tell ideas, or none when there are none. */
export interface LaterIdeas { steps: Script["steps"] }
export interface CallStatus { call: CallCard; workout: WorkoutView; home: HomeView }
/**
 * `moved` is set after "tomorrow". `when` is null when no new call was planned. `ringsAt` is the clock time at which the
 * coach rings by itself, or null when it does not.
 */
export interface RespondSaved { when: string | null; ringsAt: string | null; moved: DecisionResult | null; home: HomeView }
export interface FinishSaved { call: CallCard; home: HomeView }

export const RespondRequest = z.strictObject({ choice: z.enum(["later", "tomorrow"]) });
export type RespondRequest = z.infer<typeof RespondRequest>;

export const AnswerRequest = z.strictObject({
  // not_asked: the ring did not promise a live call
  mic: z.enum(["granted", "denied", "missing", "not_asked"]), fallbackFrom: z.enum(["voice_agent", "press_to_talk", "scripted"]).optional(),
});
export type AnswerRequest = z.infer<typeof AnswerRequest>;

export const ConnectedRequest = z.strictObject({ interactionId: z.string().min(1).max(200).optional() });
export type ConnectedRequest = z.infer<typeof ConnectedRequest>;

export const FinishRequest = z.strictObject({
  by: z.enum(["user", "coach", "timeout", "network", "error"]), seconds: z.int().min(0).max(3600),
  outcome: z.strictObject({
    decision: z.enum(["confirmed", "later_today", "tomorrow", "skipped"]).optional(), felt: FeltAnswer.optional(),
    pain: z.strictObject({ area: Area, urgent: z.boolean() }).optional(), note: z.string().max(500).optional(),
    source: z.enum(["taps", "client_transcript"]),               // the other sources are the server's own
  }).optional(),
  transcript: z.array(z.strictObject({ who: z.enum(["coach", "you"]), text: z.string().max(400) })).max(80).optional(),
});
export type FinishRequest = z.infer<typeof FinishRequest>;

export const SpeechRequest = z.strictObject({
  speech: z.string().min(1).max(1000), lang: z.string().max(10), sig: z.string().max(100),
});
export type SpeechRequest = z.infer<typeof SpeechRequest>;

export const CreateCall = z.strictObject({
  kind: z.enum(["pre_workout", "post_workout"]),
  delaySeconds: z.union([z.literal(0), z.literal(5), z.literal(20), z.literal(60), z.literal(120)]),
});
export type CreateCall = z.infer<typeof CreateCall>;
export interface CallCreated { call: CallCard }
