import type { ScriptOf, StepOf } from "@/domain/script/types";
import type { Line } from "./calls";

export type { Choice, Effect } from "@/domain/script/types";
export type Step = StepOf<Line>;
export type Script = ScriptOf<Line>;
