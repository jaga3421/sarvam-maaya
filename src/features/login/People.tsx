import Link from "next/link";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { PERSON_CARDS, SET_UP_YOURSELF, type SignInWays } from "@/contracts/session";
import { InstallGate } from "../push/InstallGate";
import { AccountForm } from "./AccountForm";
import { InstallCard } from "./InstallCard";
import { PersonCards } from "./PersonCards";
import styles from "./login.module.css";

interface Props {
  mayNeedInstall: boolean;
  /** Null when our own server makes the sessions, without Supabase. Then there are no accounts, only guests. */
  ways: SignInWays | null;
  /** Came to try it without an account. */
  isDemo: boolean;
}

/**
 * An account, or one of the two people to try the app with. When a code is needed, only for invited visitors.
 * Keep this a server component. The scripts of a page go to every visitor, also before the code is right, so text
 * for invited people must stay on the server and be passed down to client parts as props. The form for accounts has
 * only words that the home page has too.
 */
export function People({ mayNeedInstall, ways, isDemo }: Props) {
  const people = <PersonCards cards={PERSON_CARDS} own={{ id: SET_UP_YOURSELF, title: "Set it up yourself" }} busyText="Getting ready…" ways={ways} />;
  return (
    <div className={styles.form}>
      <InstallGate mayNeedInstall={mayNeedInstall} card={<InstallCard />} continueText="Continue in the browser">
        {ways && !isDemo ? (
          <>
            <FocusHeading>Log in or sign up</FocusHeading>
            <AccountForm ways={ways} />
            <h2>Or try the demo</h2>
            {people}
          </>
        ) : (
          <>
            <FocusHeading>Who do you want to be?</FocusHeading>
            <p>Look around with Asha or Ravi, or set up your own. You need no account.</p>
            {people}
            <p><Link href="/">Back</Link></p>
          </>
        )}
      </InstallGate>
    </div>
  );
}
