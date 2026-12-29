"use client";

import { type FormEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { InView } from "@/components/ui/InView";
import { showFirstWrong } from "@/components/ui/show-wrong";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { ProfileSaved } from "@/contracts/profile";
import type { Measurement, Profile } from "@/domain/types";
import { type Problem, problemOf } from "../home/useHome";
import { checkStep, type Draft, type Problems } from "../onboarding/draft";
import { AboutMe, AllTimes, Food, Goals, HowMuch, Language, WhatYouHave } from "../onboarding/steps";
import { YourBody } from "../onboarding/YourBody";
import { sayDate } from "../home/words";
import { draftOf, type Part, replacedBy, STEP_OF, withPart } from "./edit";
import { sayNumbers } from "./words";
import styles from "./settings.module.css";
import { useApi } from "../useApi";

const VIEWS = { name: AboutMe, language: Language, body: YourBody, food: Food, experience: HowMuch, equipment: WhatYouHave, times: AllTimes, goals: Goals };

interface Props { part: Part; profile: Profile; onSaved: (saved: ProfileSaved, before: Profile) => void }

/** The form of one part, for a sheet. */
export function EditPart({ part, profile, onSaved }: Props) {
  const api = useApi();
  const [draft, setDraft] = useState(() => draftOf(profile));
  const [problems, setProblems] = useState<Problems>({});
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The numbers that the date from a page already has. */
  const [old, setOld] = useState<Measurement | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useKeepSheetOpen(isBusy);
  const View = VIEWS[part];

  const change = (changes: Partial<Draft>) => {
    setDraft((last) => ({ ...last, ...changes }));
    setOld(null);
    setProblems((last) => Object.fromEntries(Object.entries(last).filter(([field]) => !(field in changes))));
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const now = new Date().toISOString();
    const found = checkStep(STEP_OF[part], draft, now);
    if (Object.keys(found).length > 0) {
      flushSync(() => setProblems(found));
      return showFirstWrong(form.current);
    }
    setBusy(true);
    setProblem(null);
    try {
      // A pain report can have changed the profile since this page read it.
      const before = (await api.getProfile()).profile ?? profile;
      const replaced = part === "body" ? replacedBy(before, draft) : null;
      if (replaced && replaced.date !== old?.date) {
        setOld(replaced);
        setBusy(false);
        return;
      }
      onSaved(await api.saveProfile(withPart(before, part, draft, now)), before);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };

  return (
    <form ref={form} className={styles.form} method="post" onSubmit={(event) => void save(event)} noValidate>
      <View draft={draft} problems={problems} change={change} />
      {problem && <InView on={problem}><ErrorNote error={problem} /></InView>}
      <div role="status">{old && <p>You already have numbers for {sayDate(old.date)}: {sayNumbers(old, draft.units)}. Replace them?</p>}</div>
      <Button type="submit" busy={isBusy} busyText="Saving…">{old ? "Replace them" : "Save"}</Button>
      {old && !isBusy && <Button tone="plain" onClick={() => setOld(null)}>Keep the old ones</Button>}
    </form>
  );
}
