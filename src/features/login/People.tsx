import Link from "next/link";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FocusHeading } from "@/components/ui/FocusHeading";
import { PERSON_CARDS } from "@/contracts/session";
import { InstallGate } from "../push/InstallGate";
import { GoogleButton } from "./GoogleButton";
import { InstallCard } from "./InstallCard";
import { PersonCards } from "./PersonCards";
import type { SignInWays } from "./supabase";
import styles from "./login.module.css";

/** Why somebody is back from Google without a session. */
const PROBLEMS: Record<string, string> = {
  "sign-in": "Sign-in did not finish. Try again.",
  limit: "Too many tries. Try again tomorrow.",
};

interface Props {
  mayNeedInstall: boolean;
  /** Null when our own server makes the sessions, without Supabase. */
  ways: (SignInWays & { hasGoogle: boolean }) | null;
  problem: string | null;
  /** Came for a try without an account, so accounts are only a link. */
  isGuest: boolean;
}

/**
 * The choice between an account and a guest, who picks a person. When a code is needed, only for invited visitors.
 * Keep this a server component. The scripts of a page go to every visitor, also before the code is right, so text
 * for invited people must stay on the server and be passed down to client parts as props.
 */
export function People({ mayNeedInstall, ways, problem, isGuest }: Props) {
  const message = problem !== null && Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem]! : null;
  return (
    <div className={styles.form}>
      <InstallGate mayNeedInstall={mayNeedInstall} card={<InstallCard />} continueText="Continue in the browser">
        <FocusHeading>Who is training today?</FocusHeading>
        {message && <ErrorNote error={{ message, retryable: false }} />}
        {!isGuest && (ways?.hasGoogle ? (
          <>
            <h2>Log in or sign up</h2>
            <p>Set up your own plan. Only for adults.</p>
            <GoogleButton ways={ways} text="Continue with Google" busyText="Opening Google…" />
            <h2>Continue as guest</h2>
          </>
        ) : <p>Accounts are not open yet. Continue as a guest for now.</p>)}
        <PersonCards cards={PERSON_CARDS} busyText="Setting up…" ways={ways} />
        <p>Asha, Ravi and Meera are made up. If you start fresh, please make up your numbers too.</p>
        {isGuest && ways?.hasGoogle && <p><Link href="/login">Log in or sign up instead</Link></p>}
      </InstallGate>
    </div>
  );
}
