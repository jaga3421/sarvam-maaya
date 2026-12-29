import { useState } from "react";
import type { ProfileSaved } from "@/contracts/profile";
import { HowTo } from "../home/HowTo";
import { DayPart } from "./DayPart";
import { daysOf } from "./days";
import styles from "./plan.module.css";

/** The next seven days. */
export function PlanDays({ profile, home }: ProfileSaved) {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <>
      <ol className={styles.days}>
        {daysOf({ profile, home }).map((day, ahead) => <li key={day.date}><DayPart day={day} isToday={ahead === 0} howTo={home.howTo} onShow={setShown} /></li>)}
      </ol>
      <HowTo name={shown} howTo={home.howTo} onClose={() => setShown(null)} />
    </>
  );
}
