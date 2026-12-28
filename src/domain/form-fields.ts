import type {
  BodyArea, Equipment, Experience, FoodPreference, Goal, LanguageCode, LocalDate, LocalTime, Profile, Weekday,
} from './types';

export const FORM_PAGES = ['about', 'body', 'training', 'times'] as const;
export type FormPage = (typeof FORM_PAGES)[number];

/** What was heard for a page of the setup. A missing field means: nothing heard, leave the form as it is. */
export interface FormFields {
  // about
  displayName?: string; bornOn?: LocalDate; place?: string;
  // body: always cm and kg. `units` says how it was told
  heightCm?: number; weightKg?: number; waistCm?: number; units?: Partial<NonNullable<Profile['units']>>;
  // training
  language?: { code: LanguageCode; mix: boolean }; experience?: Experience; equipment?: Equipment[] | 'nothing'; loadKg?: number;
  goals?: Goal[]; food?: FoodPreference; hurts?: BodyArea[] | 'nothing';
  // times
  workoutTime?: LocalTime; callTime?: LocalTime; callAfterMinutes?: NonNullable<Profile['callAfterMinutes']>; restDays?: Weekday[];
  handsFree?: boolean; hasPlan?: boolean;
}
