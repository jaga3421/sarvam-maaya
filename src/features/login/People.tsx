import Link from "next/link";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { PERSON_CARDS, type SignInWays } from "@/contracts/session";
import { InstallGate } from "../push/InstallGate";
import { AccountForm } from "./AccountForm";
import { InstallCard } from "./InstallCard";
import { PersonCards } from "./PersonCards";
import styles from "./login.module.css";

interface Props {
  mayNeedInstall: boolean;
  /** Null when our own server makes the sessions, without Supabase. Then there are no accounts, only guests. */
  ways: SignInWays | null;
  /** Came for a try without an account. */
  isGuest: boolean;
}

/**
 * An account, or a guest, who picks a person. When a code is needed, only for invited visitors.
 * Keep this a server component. The scripts of a page go to every visitor, also before the code is right, so text
 * for invited people must stay on the server and be passed down to client parts as props. The form for accounts has
 * only words that the first page has too.
 */
export function People({ mayNeedInstall, ways, isGuest }: Props) {
  return (
    <div className={styles.form}>
      <InstallGate mayNeedInstall={mayNeedInstall} card={<InstallCard />} continueText="Continue in the browser">
        {ways && !isGuest ? (
          <>
            <FocusHeading>Log in or sign up</FocusHeading>
            <AccountForm ways={ways} />
            <p><Link href="/login?guest">Continue as guest</Link></p>
          </>
        ) : (
          <>
            <FocusHeading>Who is training today?</FocusHeading>
            {!isGuest && <p>Accounts are not open yet. Continue as a guest for now.</p>}
            <PersonCards cards={PERSON_CARDS} busyText="Setting up…" ways={ways} />
            <p>Asha, Ravi and Meera are made up. If you start fresh, please make up your numbers too.</p>
            {ways && <p><Link href="/login">Log in or sign up instead</Link></p>}
          </>
        )}
      </InstallGate>
    </div>
  );
}
