"use client";

import { type FormEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { useKeepSheetOpen } from "@/components/ui/Sheet";
import type { ProfileSaved } from "@/contracts/profile";
import type { Profile } from "@/domain/types";
import { api } from "../api";
import { type Problem, problemOf } from "../home/useHome";
import { checkStep, type Draft, type Problems } from "../onboarding/draft";
import { Food, Goals, HowMuch, NameAndLanguage, WhatYouHave, When, YourBody } from "../onboarding/steps";
import { draftOf, type Part, STEP_OF, withPart } from "./edit";
import styles from "./settings.module.css";

const VIEWS = { name: NameAndLanguage, body: YourBody, food: Food, experience: HowMuch, equipment: WhatYouHave, times: When, goals: Goals };

interface Props { part: Part; profile: Profile; onSaved: (saved: ProfileSaved, before: Profile) => void }

/** The form of one part, for a sheet. */
export function EditPart({ part, profile, onSaved }: Props) {
  const [draft, setDraft] = useState(() => draftOf(profile));
  const [problems, setProblems] = useState<Problems>({});
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useKeepSheetOpen(isBusy);
  const View = VIEWS[part];

  const change = (changes: Partial<Draft>) => {
    setDraft((old) => ({ ...old, ...changes }));
    setProblems((old) => Object.fromEntries(Object.entries(old).filter(([field]) => !(field in changes))));
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const now = new Date().toISOString();
    const found = checkStep(STEP_OF[part], draft, now);
    if (Object.keys(found).length > 0) {
      flushSync(() => setProblems(found));
      form.current?.querySelector<HTMLElement>("[aria-invalid], [data-invalid] input")?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      // A pain report can have changed the profile since this page read it.
      const before = (await api.getProfile()).profile ?? profile;
      onSaved(await api.saveProfile(withPart(before, part, draft, now)), before);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  };

  return (
    <form ref={form} className={styles.form} method="post" onSubmit={(event) => void save(event)} noValidate>
      <View draft={draft} problems={problems} change={change} />
      {problem && <ErrorNote error={problem} />}
      <Button type="submit" busy={isBusy} busyText="Saving…">Save</Button>
    </form>
  );
}
