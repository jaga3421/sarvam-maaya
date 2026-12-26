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
}

/**
 * The choice of a person, for invited visitors.
 * Keep this a server component. The scripts of a page go to every visitor, also before the code is right, so text
 * for invited people must stay on the server and be passed down to client parts as props.
 */
export function People({ mayNeedInstall, ways, problem }: Props) {
  const message = problem !== null && Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem]! : null;
  // Somebody with an account sets up their own plan there, and not as a sample.
  const cards = ways ? PERSON_CARDS.filter(({ id }) => id !== "fresh_start") : PERSON_CARDS;
  return (
    <div className={styles.form}>
      <InstallGate mayNeedInstall={mayNeedInstall} card={<InstallCard />} continueText="Continue in the browser">
        <FocusHeading>Who is training today?</FocusHeading>
        {message && <ErrorNote error={{ message, retryable: false }} />}
        {ways && <h2>Try with a sample person</h2>}
        <PersonCards cards={cards} busyText="Setting up…" ways={ways} />
        <p>These people are made up. Nothing here is real health data.</p>
        {ways?.hasGoogle && (
          <>
            <h2>Set up your own plan</h2>
            <p>Only for adults.</p>
            <GoogleButton ways={ways} text="Continue with Google" busyText="Opening Google…" />
          </>
        )}
      </InstallGate>
    </div>
  );
}
