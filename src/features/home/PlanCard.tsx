"use client";

import Link from "next/link";
import { useState } from "react";
import type { DayPlan, HomeView } from "@/contracts/calls";
import { HowTo, Moves } from "./HowTo";
import { planOf } from "./kind-words";
import { EASY_DAY } from "./words";
import styles from "./PlanCard.module.css";

export function PlanCard({ plan: { today, tomorrow }, howTo }: Pick<HomeView, "plan" | "howTo">) {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <section className={styles.card} aria-label="My workout plan">
      <h2 className={styles.title}>My workout plan</h2>
      {/* The tour points at the days alone, so that its words have room beside them on a small phone. */}
      <div className={styles.days} data-tour="plan">
        <Day title="Today" day={today} howTo={howTo} onShow={setShown} />
        <Day title="Tomorrow" day={tomorrow} howTo={howTo} onShow={setShown} />
      </div>
      <Link href="/app/plan" className={styles.all}>See my whole plan</Link>
      <HowTo name={shown} howTo={howTo} onClose={() => setShown(null)} />
    </section>
  );
}

function Day({ title, day, howTo, onShow }: { title: string; day: DayPlan; howTo: HomeView["howTo"]; onShow: (name: string) => void }) {
  const { title: about, note, moves, more } = planOf(day);
  return (
    <div className={styles.day}>
      <h3>{title}</h3>
      <p className={styles.about}>{about}</p>
      {moves.length > 0 && !note && day.workout?.isEasy && <p className={styles.easy}>{EASY_DAY}</p>}
      {note && <p className={styles.note}>{note}</p>}
      {moves.length > 0 && <Moves moves={moves} howTo={howTo} onShow={onShow} />}
      {more > 0 && <p className={styles.more}>and {more} more</p>}
    </div>
  );
}
