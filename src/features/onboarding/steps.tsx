import { useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { CheckField } from "@/components/ui/CheckField";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { Field, SelectField, TimeField } from "@/components/ui/Field";
import { Stepper } from "@/components/ui/Stepper";
import { LANGUAGE_NAMES } from "@/domain/library/names";
import { CHECKED_LANGUAGES } from "@/domain/script/lines";
import { localDate } from "@/domain/time";
import type { BodyArea, Equipment, Experience, FoodPreference, Goal, LanguageCode, Weekday } from "@/domain/types";
import { type Draft, hasWeights, mostDays, pick, type Problems, withRestDays, withWorkoutTime } from "./draft";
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

const todayIn = (timeZone: string): string => localDate(new Date().toISOString(), timeZone);

export function Language({ draft, problems, change, label = "Language" }: Props & { label?: string }) {
  return (
    <div className={styles.group} data-voice="language">
      <SelectField
        label={label}
        hint={CHECKED_LANGUAGES.includes(draft.code)
          ? "Maaya speaks this on calls. The screens stay in English."
          : `Calls and screens are in English for now. A speaker still has to check what Maaya says in ${LANGUAGE_NAMES[draft.code]}. How to do each move is in it already, if we have it.`}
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
    </div>
  );
}

function TimeZone({ draft, problems, change, isNew = false }: Props & { isNew?: boolean }) {
  const zones = [...new Set([draft.timeZone, "Asia/Kolkata", ...Intl.supportedValuesOf("timeZone")])]
    .filter((zone) => zone !== "Asia/Calcutta").sort();
  return (
    <SelectField
      label="Time zone"
      autoFocus={isNew}   // the "Change" button that had the focus is gone
      value={draft.timeZone}
      error={problems.timeZone}
      onChange={(event) => change({ timeZone: event.target.value })}
    >
      {zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
    </SelectField>
  );
}

const BornOn = ({ draft, problems, change, required = false }: Props & { required?: boolean }) => (
  <Field type="date" label="Date of birth" hint="Only to check that you are 18 or older." value={draft.bornOn} error={problems.bornOn} required={required} autoComplete="bday" min="1900-01-01"
    max={todayIn(draft.timeZone)} onChange={(event) => change({ bornOn: event.target.value })} />
);
const Place = ({ draft, problems, change }: Props) => (
  <Field label="Where do you live? (optional)" hint="Only for you. We do not use it." value={draft.place} error={problems.place} autoComplete="address-level2"
    enterKeyHint="next" onChange={(event) => change({ place: event.target.value })} />
);

export const AboutYou = ({ draft, problems, change }: Props) => (
  <>
    <p className={styles.soft}>* needed</p>
    <div data-voice="displayName" className={styles.needed}>
      <Field label="Name" value={draft.displayName} error={problems.displayName} required autoComplete="given-name" enterKeyHint="next"
        onChange={(event) => change({ displayName: event.target.value })} />
    </div>
    <div data-voice="bornOn" className={styles.needed}>
      <BornOn draft={draft} problems={problems} change={change} required />
    </div>
    <div data-voice="place">
      <Place draft={draft} problems={problems} change={change} />
    </div>
  </>
);

/** For Settings. */
export function AboutMe(props: Props) {
  const { draft, problems, change } = props;
  const [changesZone, setChangesZone] = useState(false);
  return (
    <>
      <Field label="Your name" value={draft.displayName} error={problems.displayName} autoComplete="given-name" enterKeyHint="next"
        onChange={(event) => change({ displayName: event.target.value })} />
      <BornOn {...props} />
      <Place {...props} />
      <Language {...props} />
      {changesZone || problems.timeZone ? <TimeZone {...props} isNew={changesZone} /> : (
        <div className={styles.zone}>
          <p>Time zone: <strong>{draft.timeZone.replaceAll("_", " ")}</strong></p>
          <Button tone="quiet" aria-label="Change time zone" onClick={() => setChangesZone(true)}>Change</Button>
        </div>
      )}
    </>
  );
}

export const EXPERIENCE: { value: Experience; label: string }[] = [
  { value: "new", label: "I am new to this" },
  { value: "returning", label: "I used to train" },
  { value: "regular", label: "I train every week" },
];
export const HowMuch = ({ draft, problems, change, label = "Choose the closest" }: Props & { label?: string }) => (
  <ChipGroup stacked label={label} options={EXPERIENCE} value={draft.experience} error={problems.experience}
    onChange={(experience) => change({ experience })} />
);

export const KIT: { value: Equipment | "nothing"; label: string }[] = [
  { value: "nothing", label: "Nothing" }, { value: "gym", label: "I go to a gym" }, { value: "mat", label: "Mat" }, { value: "chair", label: "Chair" },
  { value: "dumbbells", label: "Dumbbells" }, { value: "band", label: "Resistance band" },
  { value: "bottles_backpack", label: "Bottles and a backpack" },
];
export const WhatYouHave = ({ draft, problems, change, label = "Choose everything you have" }: Props & { label?: string }) => (
  <>
    <ChipGroup multiple label={label} options={KIT} value={draft.kit} error={problems.kit}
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
const When = ({ draft, problems, change }: Props) => (
  <>
    <TimeField label="Workout time" value={draft.workoutTime} error={problems.workoutTime} onChange={(workoutTime) => change({ workoutTime })} />
    <TimeField label="Call time" hint="Maaya calls at this time, or 15 minutes before you start if that is earlier." value={draft.callTime}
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
export const Goals = ({ draft, problems, change, label = "Your goals" }: Props & { label?: string }) => (
  <ChipGroup multiple stacked label={label} hint="Tap them in order. The first one steers your plan." value={draft.goals} error={problems.goals}
    options={GOALS.map(({ value, label }) => {
      const place = draft.goals.indexOf(value);
      const mark = place === 0 ? "Main goal" : place > 0 ? String(place + 1) : null;
      return { value, label: <>{label}{mark && <> <em className={styles.mark}>{mark}</em></>}</> };
    })}
    onChange={(goals) => change({ goals })} />
);
export const Food = ({ draft, change, label = "Food" }: Props & { label?: string }) => (
  <ChipGroup label={label} options={FOOD} value={draft.food} onChange={(food) => change({ food })} />
);
const AREAS: { value: BodyArea | "nothing"; label: string }[] = [
  { value: "nothing", label: "Nothing" }, { value: "neck", label: "Neck" }, { value: "shoulder", label: "Shoulder" },
  { value: "elbow", label: "Elbow" }, { value: "wrist", label: "Wrist" }, { value: "back", label: "Back" }, { value: "hip", label: "Hip" },
  { value: "knee", label: "Knee" }, { value: "ankle", label: "Ankle" }, { value: "other", label: "Somewhere else" },
];
const WhatHurts = ({ draft, problems, change }: Props) => (
  <>
    <ChipGroup multiple label="Does anything hurt now?" hint="Choose every area that hurts. We leave out moves that load it." options={AREAS}
      value={draft.hurts} error={problems.hurts} onChange={(hurts) => change({ hurts: pick<BodyArea>(draft.hurts, hurts) })} />
    {draft.hurts.includes("other") && (
      <Banner tone="warn">We cannot tell which moves load “somewhere else”, so nothing is left out for it. Stop any move that hurts.</Banner>
    )}
  </>
);

export const Training = (props: Props) => (
  <>
    <Language {...props} label="Which language do you want?" />
    {props.problems.timeZone && <TimeZone {...props} />}
    <div data-voice="experience"><HowMuch {...props} label="How much do you train?" /></div>
    <div className={styles.group} data-voice="equipment loadKg"><WhatYouHave {...props} label="What do you have?" /></div>
    <div data-voice="goals"><Goals {...props} label="What do you want?" /></div>
    <div data-voice="food"><Food {...props} label="What do you eat? (optional)" /></div>
    <div className={styles.group} data-voice="hurts"><WhatHurts {...props} /></div>
  </>
);

export const CALL_AFTER: { value: Draft["callAfterMinutes"]; label: string }[] = [
  { value: 45, label: "45 min" }, { value: 60, label: "1 hour" }, { value: 90, label: "1½ hours" }, { value: 120, label: "2 hours" },
];
const YES_NO = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] as const;
const YesNo = ({ label, value, onChange }: { label: string; value: boolean | null; onChange: (value: boolean) => void }) => (
  <ChipGroup label={label} options={YES_NO} value={value === null ? null : value ? "yes" : "no"} onChange={(answer) => onChange(answer === "yes")} />
);

const CallAfter = ({ draft, change }: Props) => (
  <ChipGroup label="When should she call after it?" hint="After the start of your workout." options={CALL_AFTER} value={draft.callAfterMinutes}
    onChange={(callAfterMinutes) => change({ callAfterMinutes })} />
);
const VoiceHelp = ({ draft, change }: Props) => (
  <YesNo label="Do you want voice help during the workout?" value={draft.handsFree} onChange={(handsFree) => change({ handsFree })} />
);

/** For Settings: also what the setup does not ask. */
export const AllTimes = (props: Props) => (
  <>
    <When {...props} />
    <CallAfter {...props} />
    <VoiceHelp {...props} />
  </>
);

export const Times = ({ draft, problems, change }: Props) => (
  <>
    <div data-voice="workoutTime">
      <TimeField label="When do you work out?" value={draft.workoutTime} error={problems.workoutTime}
        onChange={(workoutTime) => change(withWorkoutTime(draft, workoutTime))} />
    </div>
    <div data-voice="callTime">
      <TimeField label="When should Maaya call you before it?" hint="At least 15 minutes before." value={draft.callTime} error={problems.callTime}
        onChange={(callTime) => change({ callTime, callChosen: true })} />
    </div>
    <div data-voice="callAfterMinutes">
      <CallAfter draft={draft} problems={problems} change={change} />
    </div>
    <div data-voice="restDays">
      <ChipGroup multiple label="Which days do you rest?" options={DAYS} value={draft.restDays} error={problems.restDays}
        onChange={(restDays) => change(withRestDays(draft, restDays))} />
    </div>
    <div data-voice="handsFree">
      <VoiceHelp draft={draft} problems={problems} change={change} />
    </div>
    <div data-voice="hasPlan">
      <YesNo label="Do you have a workout plan?" value={draft.hasPlan} onChange={(hasPlan) => change({ hasPlan })} />
    </div>
  </>
);
