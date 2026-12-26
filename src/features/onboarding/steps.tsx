import { type ReactNode, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { CheckField } from "@/components/ui/CheckField";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { Field, SelectField, TimeField } from "@/components/ui/Field";
import { Stepper } from "@/components/ui/Stepper";
import { LANGUAGE_NAMES } from "@/domain/library/names";
import { CHECKED_LANGUAGES } from "@/domain/script/lines";
import type { BodyArea, Equipment, Experience, FoodPreference, Goal, LanguageCode, Weekday } from "@/domain/types";
import { type Draft, hasWeights, mostDays, pick, type Problems, withRestDays } from "./draft";
import styles from "./onboarding.module.css";

interface Props {
  draft: Draft;
  problems: Problems;
  change: (changes: Partial<Draft>) => void;
}

export const LANGUAGES: [LanguageCode, string][] = [
  ["en", "English"], ["ta", "தமிழ் Tamil"], ["hi", "हिन्दी Hindi"], ["te", "తెలుగు Telugu"], ["bn", "বাংলা Bengali"],
  ["mr", "मराठी Marathi"], ["gu", "ગુજરાતી Gujarati"], ["kn", "ಕನ್ನಡ Kannada"], ["ml", "മലയാളം Malayalam"],
  ["pa", "ਪੰਜਾਬੀ Punjabi"], ["or", "ଓଡ଼ିଆ Odia"], ["as", "অসমীয়া Assamese"],
];
const TESTED: LanguageCode[] = ["en", "ta"];

export function NameAndLanguage({ draft, problems, change }: Props) {
  const [changesZone, setChangesZone] = useState(false);
  const zones = [...new Set([draft.timeZone, "Asia/Kolkata", ...Intl.supportedValuesOf("timeZone")])]
    .filter((zone) => zone !== "Asia/Calcutta").sort();
  return (
    <>
      <Field
        label="Your name"
        value={draft.displayName}
        error={problems.displayName}
        autoComplete="given-name"
        enterKeyHint="next"
        onChange={(event) => change({ displayName: event.target.value })}
      />
      <SelectField
        label="Language"
        hint={CHECKED_LANGUAGES.includes(draft.code)
          ? "The coach speaks this on calls. The screens stay in English."
          : `Calls and screens are in English for now. A speaker still has to check what the coach says in ${LANGUAGE_NAMES[draft.code]}. How to do each move is in it already, if we have it.`}
        value={draft.code}
        error={problems.code}
        onChange={(event) => change({ code: event.target.value as LanguageCode })}
      >
        {LANGUAGES.map(([code, name]) => (
          <option key={code} value={code}>{TESTED.includes(code) ? name : `${name} (Not tested yet)`}</option>
        ))}
      </SelectField>
      {draft.code !== "en" && (
        <CheckField label="Mix with English" checked={draft.mix} onChange={(mix) => change({ mix })} />
      )}
      {changesZone || problems.timeZone ? (
        <SelectField
          label="Time zone"
          autoFocus={changesZone}   // the "Change" button that had the focus is gone
          value={draft.timeZone}
          error={problems.timeZone}
          onChange={(event) => change({ timeZone: event.target.value })}
        >
          {zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
        </SelectField>
      ) : (
        <div className={styles.zone}>
          <p>Time zone: <strong>{draft.timeZone.replaceAll("_", " ")}</strong></p>
          <Button tone="quiet" aria-label="Change time zone" onClick={() => setChangesZone(true)}>Change</Button>
        </div>
      )}
    </>
  );
}

const AboutYou = (props: Props) => (
  <>
    <NameAndLanguage {...props} />
    <CheckField label="I am 18 or older" checked={props.draft.adult} error={props.problems.adult} onChange={(adult) => props.change({ adult })} />
  </>
);

export function YourBody({ draft, problems, change }: Props) {
  return (
    <>
      <Banner>This is a demo. Please use made-up numbers, not your real health details.</Banner>
      <Stepper label="Height, in cm" value={draft.heightCm} min={120} max={230} decimals error={problems.heightCm} onChange={(heightCm) => change({ heightCm })} />
      <Stepper label="Weight, in kg" value={draft.weightKg} min={30} max={250} decimals error={problems.weightKg} onChange={(weightKg) => change({ weightKg })} />
      <Stepper label="Waist, in cm (optional)" value={draft.waistCm} min={40} max={200} decimals error={problems.waistCm} onChange={(waistCm) => change({ waistCm })} />
      <p className={styles.soft}>We use this only to choose safer moves.</p>
    </>
  );
}

export const EXPERIENCE: { value: Experience; label: string }[] = [
  { value: "new", label: "I am new to this" },
  { value: "returning", label: "I used to train" },
  { value: "regular", label: "I train every week" },
];
export const HowMuch = ({ draft, problems, change }: Props) => (
  <ChipGroup stacked label="Choose the closest" options={EXPERIENCE} value={draft.experience} error={problems.experience}
    onChange={(experience) => change({ experience })} />
);

export const KIT: { value: Equipment | "nothing"; label: string }[] = [
  { value: "nothing", label: "Nothing" }, { value: "mat", label: "Mat" }, { value: "chair", label: "Chair" },
  { value: "dumbbells", label: "Dumbbells" }, { value: "band", label: "Resistance band" },
  { value: "bottles_backpack", label: "Bottles and a backpack" },
];
export const WhatYouHave = ({ draft, problems, change }: Props) => (
  <>
    <ChipGroup multiple label="Choose everything you have" options={KIT} value={draft.kit} error={problems.kit}
      onChange={(kit) => change({ kit: pick<Equipment>(draft.kit, kit) })} />
    {hasWeights(draft) && (
      <Stepper label="Weight in each hand, in kg" hint="Leave it empty if you do not know." value={draft.loadKg} min={0.5} max={30} step={0.5}
        error={problems.loadKg} onChange={(loadKg) => change({ loadKg })} />
    )}
  </>
);

const DAYS: { value: Weekday; label: string }[] = [
  { value: 1, label: "Mon" }, { value: 2, label: "Tue" }, { value: 3, label: "Wed" }, { value: 4, label: "Thu" },
  { value: 5, label: "Fri" }, { value: 6, label: "Sat" }, { value: 7, label: "Sun" },
];
export const When = ({ draft, problems, change }: Props) => (
  <>
    <TimeField label="Workout time" value={draft.workoutTime} error={problems.workoutTime} onChange={(workoutTime) => change({ workoutTime })} />
    <TimeField label="Call time" hint="The coach calls at this time, or an hour before you start if that is earlier." value={draft.callTime}
      error={problems.callTime} onChange={(callTime) => change({ callTime })} />
    <ChipGroup multiple label="Rest days" options={DAYS} value={draft.restDays} error={problems.restDays}
      onChange={(restDays) => change(withRestDays(draft, restDays))} />
    <Stepper label="Workouts each week" hint={mostDays(draft) === 1 ? "You train on one day, so this is 1." : `Your goal, from 1 to ${mostDays(draft)}.`} value={draft.weeklyGoal} min={1} max={mostDays(draft)}
      error={problems.weeklyGoal} onChange={(weeklyGoal) => change({ weeklyGoal, goalChosen: true })} />
    <ChipGroup label="Reminder before a workout" options={[{ value: 15, label: "15 minutes" }, { value: 30, label: "30 minutes" }]}
      value={draft.reminderMinutes} onChange={(reminderMinutes) => change({ reminderMinutes: reminderMinutes === 15 ? 15 : 30 })} />
  </>
);

export const GOALS: { value: Goal; label: string }[] = [
  { value: "strength", label: "Get stronger" }, { value: "stamina", label: "More stamina" },
  { value: "mobility", label: "Move more freely" }, { value: "habit", label: "Build a habit" },
];
export const FOOD: { value: FoodPreference; label: string }[] = [
  { value: "veg", label: "Vegetarian" }, { value: "egg", label: "Eggs too" }, { value: "non_veg", label: "Everything" },
  { value: "vegan", label: "Vegan" }, { value: "none", label: "No preference" },
];
export const Goals = ({ draft, problems, change }: Props) => (
  <ChipGroup multiple stacked label="Your goals" hint="Tap them in order. The first one steers your plan." value={draft.goals} error={problems.goals}
    options={GOALS.map(({ value, label }) => {
      const place = draft.goals.indexOf(value);
      const mark = place === 0 ? "Main goal" : place > 0 ? String(place + 1) : null;
      return { value, label: <>{label}{mark && <> <em className={styles.mark}>{mark}</em></>}</> };
    })}
    onChange={(goals) => change({ goals })} />
);
export const Food = ({ draft, change }: Props) => (
  <ChipGroup label="Food" options={FOOD} value={draft.food} onChange={(food) => change({ food })} />
);
const WhatYouWant = (props: Props) => (
  <>
    <Goals {...props} />
    <Food {...props} />
  </>
);

const AREAS: { value: BodyArea | "nothing"; label: string }[] = [
  { value: "nothing", label: "No, all good" }, { value: "neck", label: "Neck" }, { value: "shoulder", label: "Shoulder" },
  { value: "elbow", label: "Elbow" }, { value: "wrist", label: "Wrist" }, { value: "back", label: "Back" }, { value: "hip", label: "Hip" },
  { value: "knee", label: "Knee" }, { value: "ankle", label: "Ankle" }, { value: "other", label: "Somewhere else" },
];
const WhatHurts = ({ draft, problems, change }: Props) => (
  <>
    <ChipGroup multiple label="Choose every area that hurts" hint="We leave out moves that load that area." options={AREAS}
      value={draft.hurts} error={problems.hurts} onChange={(hurts) => change({ hurts: pick<BodyArea>(draft.hurts, hurts) })} />
    {draft.hurts.includes("other") && (
      <Banner tone="warn">We cannot tell which moves load “somewhere else”, so nothing is left out for it. Stop any move that hurts.</Banner>
    )}
  </>
);

export const STEP_VIEWS: { title: string; View: (props: Props) => ReactNode }[] = [
  { title: "About you", View: AboutYou },
  { title: "Your body", View: YourBody },
  { title: "How much do you train?", View: HowMuch },
  { title: "What do you have?", View: WhatYouHave },
  { title: "When?", View: When },
  { title: "What do you want?", View: WhatYouWant },
  { title: "Does anything hurt?", View: WhatHurts },
];
