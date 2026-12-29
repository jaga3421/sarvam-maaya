"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import styles from "./HowTo.module.css";

interface MovesProps { moves: WorkoutCard["moves"]; howTo: HomeView["howTo"]; onShow: (name: string) => void }

/** The moves of a day. A tap on one shows how to do it. */
export const Moves = ({ moves, howTo, onShow }: MovesProps) => (
  <ul className={styles.moves}>
    {moves.map(({ name, target }, index) => (
      <li key={index}>
        {howTo.moves[name]
          ? <button type="button" aria-haspopup="dialog" aria-label={`${name}, ${target}. How to do it`} onClick={() => onShow(name)}><span>{name}</span> <b>{target}</b></button>
          : <div><span>{name}</span> <b>{target}</b></div>}
      </li>
    ))}
  </ul>
);

/** The steps and the cue of one move, in the language of the person when we have them. */
export function HowTo({ name, howTo: { moves, ownLanguage }, onClose }: { name: string | null; howTo: HomeView["howTo"]; onClose: () => void }) {
  const [isEnglish, setEnglish] = useState(false);
  const move = name === null ? undefined : moves[name];
  const own = !isEnglish ? move?.own : undefined;
  const { steps, cue } = own ?? move ?? { steps: [], cue: "" };
  const lang = own && ownLanguage?.code;
  return (
    <Sheet open={move !== undefined} title={name ?? ""} onClose={onClose}>
      {move?.own && ownLanguage && (
        <div className={styles.language}>
          {lang && !ownLanguage.isChecked && <p>Translated by a computer. No speaker has checked it yet.</p>}
          <Button tone="quiet" onClick={() => setEnglish(!isEnglish)}>Show in {isEnglish ? ownLanguage.name : "English"}</Button>
        </div>
      )}
      <ol className={styles.steps} lang={lang}>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <p className={styles.cue} lang={lang}>{cue}</p>
    </Sheet>
  );
}
