"use client";

import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { useSettled } from "@/components/ui/useSettled";
import { spokenName } from "@/domain/library/names";
import { capitalise } from "@/domain/text";
import { CallCoach, GoHome } from "../live/actions";
import type { Logged } from "./Log";
import styles from "./log.module.css";
import { FEELINGS, saySets } from "./rows";

/** The ring comes after 10 seconds, or 15 seconds later when it got lost. */
const RING_BY_MS = 30_000;

/** What the server keeps, which is not always what was typed last. The page looks for the second call meanwhile, and its ring takes this place. */
export function Saved({ logged: { rows, isOther, saved: { home, postCallId, log: { entries, felt } } } }: { logged: Logged }) {
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    if (!postCallId) return;
    const timer = setTimeout(() => setLate(true), RING_BY_MS);
    return () => clearTimeout(timer);
  }, [postCallId]);
  const isSettled = useSettled("saved");
  const { streak, week, next } = home;
  return (
    <main className={`${styles.log} ${isSettled ? "" : styles.settling}`}>
      <FocusHeading>Saved.</FocusHeading>
      {isOther && <Banner><p>This workout was already saved with these numbers. What you changed later was not saved.</p></Banner>}
      <ul className={styles.sets}>
        {entries.map(({ exerciseId, variant, sets }) => (
          <li key={exerciseId}><span>{rows.find((row) => row.exerciseId === exerciseId)?.name ?? capitalise(spokenName(exerciseId, variant))}</span><b>{saySets(sets)}</b></li>
        ))}
      </ul>
      {felt && <p>It felt: <strong>{FEELINGS.find(({ value }) => value === felt)?.label}</strong></p>}
      <p className={styles.streak}><strong>{streak.current}</strong> in a row, {week.done} of {week.goal} this week</p>
      {next && <p>Next workout: <strong>{next.when}</strong></p>}
      {postCallId && <p role="status">{isLate ? "Your coach did not get through." : "Your coach will call in a few seconds."}</p>}
      {isLate && <CallCoach kind="post_workout">Call coach now</CallCoach>}
      <GoHome isMain={!postCallId} />
    </main>
  );
}
