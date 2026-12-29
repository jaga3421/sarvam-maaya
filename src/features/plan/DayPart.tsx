import type { HomeView } from "@/contracts/calls";
import { Moves } from "../home/HowTo";
import type { Day } from "./days";
import styles from "./plan.module.css";

export function DayPart({ day: { name, about, clock, note, moves, said }, isToday, howTo, onShow }: { day: Day; isToday: boolean; howTo: HomeView["howTo"]; onShow: (name: string) => void }) {
  const title = (
    <>
      <h2>{name}</h2>
      <p className={styles.about}><span>{about}</span>{clock && <> <span className={styles.clock}>{clock}</span></>}</p>
    </>
  );
  const list = <Moves moves={moves} howTo={howTo} onShow={onShow} />;
  if (isToday || moves.length === 0) {
    return <div className={isToday ? `${styles.day} ${styles.today}` : styles.day}>{title}{note && <p>{note}</p>}{moves.length > 0 && list}{said && <p><b>Your note:</b> {said}</p>}</div>;
  }
  return <details className={styles.day}><summary><div>{title}</div></summary>{note && <p className={styles.why}>{note}</p>}{list}</details>;
}
