import { z } from "zod";
import type { Consents, Id as IdType, Instant as InstantType, OwnPlan, Profile as ProfileType, UserDoc } from "@/domain/types";
import { type ExtraField, SIZES, TESTS } from "@/domain/library/sizes";
import { Area, ExerciseId, hasNoRepeats, hasOneDecimal, Id, LocalDate, LocalTime } from "./basics";
import type { HomeView } from "./calls";

function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const measure = (min: number, max: number) => z.number().min(min).max(max).refine(hasOneDecimal);

const Measurement = z.strictObject({
  date: LocalDate, heightCm: measure(120, 230), weightKg: measure(30, 250), ...(Object.fromEntries([
    ...SIZES.map(({ field, range: [least, most] }) => [field, measure(least, most).optional()]),
    ...TESTS.map(({ field, range: [least, most] }) => [field, z.int().min(least).max(most).optional()]),
  ]) as Record<ExtraField, z.ZodOptional<z.ZodNumber>>),
});

const InjuryInput = z.strictObject({
  area: Area, since: LocalDate, cleared: z.boolean(), source: z.enum(["setup", "call", "log", "set"]), exerciseId: ExerciseId.optional(),
});
const Injury = InjuryInput.extend({ id: Id });

const fields = z.strictObject({
  displayName: z.string().trim().min(1).max(40).refine((name) => !/[\r\n\u2028\u2029]/.test(name)),
  timeZone: z.string().min(1).max(64).refine(isTimeZone),
  language: z.strictObject({
    code: z.enum(["en", "hi", "ta", "te", "bn", "mr", "gu", "kn", "ml", "pa", "or", "as"]), mix: z.boolean(),
  }).refine(({ code, mix }) => code !== "en" || !mix, { path: ["mix"] }),
  experience: z.enum(["new", "returning", "regular"]),
  equipment: z.array(z.enum(["mat", "chair", "dumbbells", "band", "bottles_backpack", "gym"])).refine(hasNoRepeats),
  loadKg: z.number().min(0.5).max(30).optional(),
  workoutTime: LocalTime,
  callTime: LocalTime,
  restDays: z.array(z.union([1, 2, 3, 4, 5, 6, 7].map((day) => z.literal(day as 1 | 2 | 3 | 4 | 5 | 6 | 7)))).max(6).refine(hasNoRepeats),
  weeklyGoal: z.int().min(1).max(7),
  goals: z.array(z.enum(["strength", "stamina", "mobility", "habit"])).min(1).max(4).refine(hasNoRepeats),
  injuries: z.array(InjuryInput).max(100),
  food: z.enum(["veg", "egg", "non_veg", "vegan", "none"]),
  reminderMinutes: z.union([z.literal(15), z.literal(30)]),
  measurements: z.array(Measurement).max(50)
    .refine((list) => list.every((item, index) => index === 0 || list[index - 1]!.date <= item.date)),   // newest last
  adultConfirmed: z.literal(true),
  bornOn: LocalDate.optional(),
  place: z.string().trim().max(60).refine((text) => !/[\p{Cc}\u2028\u2029]/u.test(text)).optional(),
  units: z.strictObject({ height: z.enum(["cm", "ft"]), weight: z.enum(["kg", "lb"]), size: z.enum(["cm", "in"]).optional() }).optional(),
  callAfterMinutes: z.union([z.literal(45), z.literal(60), z.literal(90), z.literal(120)]).optional(),
  handsFree: z.boolean().optional(),
  tourSeen: z.literal(true).optional(),
});

type Checked = Pick<ProfileType, "equipment" | "loadKg" | "weeklyGoal" | "restDays">;
const loadFits = ({ loadKg, equipment }: Checked): boolean =>
  loadKg === undefined || equipment.includes("dumbbells") || equipment.includes("bottles_backpack");
const goalFits = ({ weeklyGoal, restDays }: Checked): boolean => weeklyGoal <= 7 - restDays.length;

/** What PUT /api/v1/profile takes: the whole profile, without the IDs of injuries. */
export const ProfileInput = fields
  .refine(loadFits, { path: ["loadKg"] }).refine(goalFits, { path: ["weeklyGoal"] });
export type ProfileInput = z.infer<typeof ProfileInput>;

export const Profile: z.ZodType<ProfileType> = fields.extend({ injuries: z.array(Injury).max(100) })
  .refine(loadFits, { path: ["loadKg"] }).refine(goalFits, { path: ["weeklyGoal"] });

export const ConsentRequest = z.strictObject({ kind: z.enum(["calls", "camera", "documents"]), granted: z.boolean() });
export type ConsentRequest = z.infer<typeof ConsentRequest>;

export interface ProfileView {
  profile: ProfileType | null; consents: Consents; kind: UserDoc["kind"];
  /** Only when the person uses a plan of their own. */
  ownPlan?: OwnPlan;
  devices: { id: IdType; platform: "ios" | "android" | "desktop"; createdAt: InstantType }[];
}
export interface ProfileSaved { profile: ProfileType; home: HomeView }
export interface ConsentSaved { consents: Consents }
