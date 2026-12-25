import { z } from "zod";
import type { DayMark } from "@/domain/progress";
import type {
  CallKind, CallState, EngineKind, FaultCode, Id, Instant, LocalDate, MistakeState, PushUpVariant, SetSource, WorkoutState, WorkoutType,
} from "@/domain/types";

export interface MoveView {
  exerciseId: string; name: string; variant?: PushUpVariant; sets: number; reps?: number; holdSeconds?: number;
  eachSide: boolean; weightKg?: number; steps: string[]; cue: string;
  formCheck: "available" | "not_yet" | "off";     // off: not a beginner
}
export interface WorkoutCard {
  id: Id; date: LocalDate; startAt: Instant; when: string; state: WorkoutState; type: WorkoutType;
  moves: { name: string; target: string }[];      // target: "2 × 10", "2 × 15 s each side"
}
export interface WorkoutView extends WorkoutCard {
  items: MoveView[]; virtualPt: boolean;
  focus?: { exerciseId: string; fault: FaultCode; cue: string };
  sets: { id: Id; exerciseId: string; source: SetSource; reps?: number; holdSeconds?: number; faultyReps: Partial<Record<FaultCode, number>> }[];
  leftOut: { name: string; why: string }[];       // "Needs dumbbells", "You told us your knee hurts"
}
export interface CallCard { id: Id; kind: CallKind; state: CallState; engine?: EngineKind; workout: WorkoutCard; ringEndsAt?: Instant }
export interface HomeView {
  serverNow: Instant; timeZone: string; displayName: string; demo: boolean;
  next: WorkoutCard | null; upcoming: WorkoutCard[];
  streak: { current: number; best: number };
  week: { done: number; goal: number; days: { date: LocalDate; mark: DayMark }[] };
  insight: { text: string; trend: MistakeState | "none" };
  activeCall: CallCard | null; pushReady: boolean; callsConsent: boolean;
}
export interface LiveView { call: CallCard | null; workout: WorkoutView | null; show: "incoming" | "call" | "workout" | "idle" }

/**
 * What the browser gets when a call is answered. The other engines, press_to_talk and scripted, join this type
 * together with their own code.
 */
export type CallTicket = {
  callId: Id; kind: CallKind; maxSeconds: number;
  fallbackReason?: "mic" | "daily" | "build" | "live" | "off" | "failed";
} & {
  engine: "voice_agent";
  agent: {
    slot: "pre" | "post"; version: number;
    userIdentifier: Id;                              // the call's ID, never the user's
    languageName: string; greeting: string; variables: Record<string, string>; callToken: string;
  };
};

export const CreateCall = z.strictObject({
  kind: z.enum(["pre_workout", "post_workout"]),
  delaySeconds: z.union([z.literal(0), z.literal(20), z.literal(60), z.literal(120)]),
});
export type CreateCall = z.infer<typeof CreateCall>;
export interface CallCreated { call: CallCard }
