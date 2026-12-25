"use client";

import { useEffect, useState } from "react";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { useSettled } from "@/components/ui/useSettled";
import { CallCoach, GoHome } from "../live/actions";
import type { Logged } from "./Log";
import styles from "./log.module.css";
import { saySets } from "./rows";

/** The ring comes after 10 seconds, or 15 seconds later when it got lost. */
const RING_BY_MS = 30_000;

/** What was saved. The page looks for the second call meanwhile, and its ring takes this place. */
export function Saved({ logged: { entries, rows, saved: { home, postCallId } } }: { logged: Logged }) {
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
      <ul className={styles.sets}>
        {entries.map(({ exerciseId, sets }) => (
          <li key={exerciseId}><span>{rows.find((row) => row.exerciseId === exerciseId)?.name}</span><b>{saySets(sets)}</b></li>
        ))}
      </ul>
      <p className={styles.streak}><strong>{streak.current}</strong> in a row, {week.done} of {week.goal} this week</p>
      {next && <p>Next workout: <strong>{next.when}</strong></p>}
      {postCallId && <p role="status">{isLate ? "Your coach did not get through." : "Your coach will call in a few seconds."}</p>}
      {isLate && <CallCoach kind="post_workout">Call coach now</CallCoach>}
      <GoHome isMain={!postCallId} />
    </main>
  );
}
