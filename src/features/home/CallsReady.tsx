import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { CallsConsent } from "../consent/CallsConsent";
import { DeviceSteps } from "../push/DeviceSteps";
import styles from "./home.module.css";

const KEY = "maaya.calls-ready";

/** Whether this person has passed the screen in this tab. */
export function hasPassed(owner: string): boolean {
  try {
    return sessionStorage.getItem(KEY) === owner;
  } catch {
    return true;
  }
}
function keepPassed(owner: string): void {
  try {
    sessionStorage.setItem(KEY, owner);
  } catch { /* then it does not come at all */ }
}

/** Before the first look at home: one screen for all that calls need. The last page of the set-up has the same steps. */
export function CallsReady({ owner, hasConsent, onDone }: { owner: string; hasConsent: boolean; onDone: () => void }) {
  const [isAllowed, setAllowed] = useState(hasConsent);
  const [isAsking, setAsking] = useState(false);
  return (
    <main className={styles.home}>
      <section className={styles.ready}>
        <FocusHeading>Let Maaya call you</FocusHeading>
        <p>{isAllowed ? "Good. Now let this device ring for her, and let her hear you."
          : "Maaya is an AI gym buddy who calls you before and after a workout. She needs your OK for that. Her calls ring here in the app, so she needs no phone number."}</p>
        {isAllowed ? <DeviceSteps /> : <Button onClick={() => setAsking(true)}>Allow calls</Button>}
        <Button tone={isAllowed ? "main" : "quiet"} onClick={() => { keepPassed(owner); onDone(); }}>{isAllowed ? "Go on" : "Not now"}</Button>
      </section>
      <CallsConsent open={isAsking} onClose={() => setAsking(false)} onSaved={() => setAllowed(true)} onAnswer={() => setAsking(false)} />
    </main>
  );
}
