import Link from "next/link";
import type { DayPlan, HomeView } from "@/contracts/calls";
import { planOf } from "./kind-words";
import { EASY_DAY } from "./words";
import styles from "./PlanCard.module.css";

export function PlanCard({ plan: { today, tomorrow } }: Pick<HomeView, "plan">) {
  return (
    <section className={styles.card} data-tour="plan">
      <h2 className={styles.title}>My workout plan</h2>
      <div className={styles.days}>
        <Day title="Today" day={today} />
        <Day title="Tomorrow" day={tomorrow} />
      </div>
      <Link href="/app/plan" className={styles.all}>See my whole plan</Link>
    </section>
  );
}

function Day({ title, day }: { title: string; day: DayPlan }) {
  const { title: about, note, moves, more } = planOf(day);
  return (
    <div className={styles.day}>
      <h3>{title}</h3>
      <p className={styles.about}>{about}</p>
      {moves.length > 0 && !note && day.workout?.isEasy && <p className={styles.easy}>{EASY_DAY}</p>}
      {note && <p className={styles.note}>{note}</p>}
      {moves.length > 0 && (
        <ul>
          {moves.map((move, index) => (
            <li key={index}>
              <span>{move.name}</span> <b>{move.target}</b>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <p className={styles.more}>and {more} more</p>}
    </div>
  );
}
