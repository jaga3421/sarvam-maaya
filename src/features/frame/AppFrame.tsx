import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./frame.module.css";
import { CallIcon, FormCheckIcon, HomeIcon, PlanIcon, SettingsIcon } from "./icons";
import { Menu } from "./Menu";

export type Here = "home" | "plan" | "form-check" | "settings";
interface Props { here: Here; name: string; isDemo: boolean; hasAccount: boolean; children: ReactNode }
interface Place { here: Here; label: string; /** What a screen reader says, when the label is short. */ says?: string; icon: ReactNode }

const LEFT: Place[] = [
  { here: "home", label: "Home", icon: <HomeIcon /> }, { here: "plan", label: "Plan", says: "Workout plan", icon: <PlanIcon /> },
];
const RIGHT: Place[] = [
  { here: "form-check", label: "Form check", icon: <FormCheckIcon /> }, { here: "settings", label: "Settings", icon: <SettingsIcon /> },
];

/** The bars around the pages of a person who is set up. The page brings its own <main>. */
export function AppFrame({ here, name, isDemo, hasAccount, children }: Props) {
  const link = (place: Place) => (
    <Link key={place.here} href={`/app/${place.here}`} aria-label={place.says} aria-current={place.here === here ? "page" : undefined} className={styles.place}>
      {place.icon}
      <span>{place.label}</span>
    </Link>
  );
  return (
    <>
      <header className={styles.top}>
        <div>
          <span className={styles.picture} aria-hidden="true">{[...name][0]?.toUpperCase()}</span>
          <div className={styles.who}>
            <p className={styles.welcome}>Welcome {name}</p>
            {isDemo && <p className={styles.demo}>Demo</p>}
          </div>
          <Menu here={here} isDemo={isDemo} hasAccount={hasAccount} />
        </div>
      </header>
      {children}
      <nav aria-label="Main" className={styles.bar}>
        {LEFT.map(link)}
        <Link href="/app/talk" className={styles.call} data-tour="call-maaya">
          <span className={styles.round}><CallIcon /></span>
          <span>Call Maaya</span>
        </Link>
        {RIGHT.map(link)}
      </nav>
    </>
  );
}
