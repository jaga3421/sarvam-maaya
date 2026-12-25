import { FocusHeading } from "@/components/ui/FocusHeading";
import { PERSON_CARDS } from "@/contracts/session";
import { InstallGate } from "../push/InstallGate";
import { InstallCard } from "./InstallCard";
import { PersonCards } from "./PersonCards";
import styles from "./login.module.css";

/**
 * The choice of a person, for invited visitors.
 * Keep this a server component. The scripts of a page go to every visitor, also before the code is right, so text
 * for invited people must stay on the server and be passed down to client parts as props.
 */
export function People({ mayNeedInstall }: { mayNeedInstall: boolean }) {
  return (
    <div className={styles.form}>
      <InstallGate mayNeedInstall={mayNeedInstall} card={<InstallCard />} continueText="Continue in the browser">
        <FocusHeading>Who is training today?</FocusHeading>
        <PersonCards cards={PERSON_CARDS} busyText="Setting up…" />
        <p>These people are made up. Nothing here is real health data.</p>
      </InstallGate>
    </div>
  );
}
