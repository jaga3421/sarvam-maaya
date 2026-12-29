import Link from "next/link";
import type { DayTile } from "@/contracts/calls";
import type { LocalDate } from "@/domain/types";
import { aboutDay, LOG_YESTERDAY, sayFelt, TYPE_NAMES } from "./kind-words";
import styles from "./StreakCard.module.css";

/** What is inside the sheet of one day. `canTell`: it can still be logged. */
export function DaySheet({ day, today, canTell }: { day: DayTile; today: LocalDate; canTell: boolean }) {
  const { type, name, did, felt, note } = day;
  return (
    <div className={styles.day}>
      {type && <p className={styles.kind}>{name ?? TYPE_NAMES[type]}</p>}
      <p>{aboutDay(day, today)}</p>
      {did && (
        <ul className={styles.did}>
          {did.map((move, index) => (
            <li key={index}>
              <span>{move.name}</span>
              <b>{move.amounts}</b>
            </li>
          ))}
        </ul>
      )}
      {felt && <p>{sayFelt(felt)}</p>}
      {note && <p className={styles.note}><b>Your note</b> {note}</p>}
      {canTell && <Link href={LOG_YESTERDAY} className={styles.tell}>I did it. Tell Maaya</Link>}
    </div>
  );
}
