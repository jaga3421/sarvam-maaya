import Link from "next/link";
import { notFound } from "next/navigation";
import { Banner } from "@/components/ui/Banner";
import styles from "@/features/lab/lab.module.css";
import { MoveTest, type MoveWords } from "@/features/lab/MoveTest";
import { SAMPLE_TICKET } from "@/features/lab/sample-ticket";
import { VoiceTest, type VoiceWords } from "@/features/lab/VoiceTest";
import { SignedIn } from "@/features/SignedIn";
import { canOpenLab, liveCallProblems, ownerOfVisitor, placeOfVisitor, voiceProblems } from "@/server/session";

// Never write the header's name in these texts: the test searches this page for it.
const WORDS: VoiceWords = {
  start: "Start the call",
  startAgain: "Start another call",
  hangUp: "Hang up",
  mute: "Mute me",
  unmute: "Unmute me",
  live: "Test call",
  seconds: "Seconds connected:",
  coach: "Coach",
  you: "You",
  searching: "Searching for the key…",
  states: {
    asking: "Allow the microphone…",
    connecting: "Connecting…",
    listening: "Maaya is listening",
    speaking: "Maaya is speaking",
    thinking: "Maaya is thinking",
  },
  problems: {
    mic: "The microphone did not open. Allow it for this site in your browser’s settings, then try again.",
    limit: "Today’s 10 test calls are used up. Try again tomorrow.",
    auth: "The site did not let this page start a call. Enter the invite code again at /login.",
    network:
      "The call was not set up. Check your internet. If something is listed as missing above, fix that first. If not, the voice service refused or could not be reached, and the server’s log has the status.",
    timeout: "Nobody answered within 10 seconds. Check your internet and try again.",
  },
  report: {
    title: "Result",
    copy: "Copy the result",
    copied: "Copied",
    copyFailed: "Could not copy. Select the text instead.",
    name: "T1 live call",
    connected: "Connected",
    yes: "yes",
    no: "no",
    none: "none",
    interaction: "Interaction ID",
    length: "Seconds connected",
    endedBy: "Ended by",
    states: "States",
    lines: "Lines of text, coach / you",
    host: "Live line goes to",
    mic: "Times this page asked for the microphone",
    micUndecided: "Of those, with no answer saved in the browser",
    requests: "Requests during the call",
    requestsWithKey: "Requests that carried a key (must be 0)",
    scripts: "Scripts searched",
    scriptsUnread: "Scripts that could not be read",
    scriptsWithWord: "Scripts that name a key header",
    scriptsWithValue: "Scripts that hold a key (must be 0)",
  },
};

const MOVE_WORDS: MoveWords = {
  start: "Start the move test",
  hangUp: "End the move test",
  title: "Move test",
  workout: "On the server the workout is",
  changes: "Saved changes, in seconds since the start:",
  noChanges: "None yet",
  states: { asking: "Allow the microphone…", ringing: "The coach is ringing…", connecting: "Connecting…", live: "Talk to the coach" },
  problems: {
    mic: "The microphone did not open. Allow it for this site in your browser’s settings, then try again.",
    ring: "The coach did not ring. Try again.",
    scripted: "The server gave the scripted call. A limit may be reached, or the voice service did not answer.",
    other: "The call did not start. Check your internet and try again.",
  },
  report: {
    title: "Result", copy: "Copy this result", copied: "Copied", copyFailed: "Could not copy. Select the text instead.",
    name: "T2 move by voice", before: "Before", change: "Change after", none: "none", length: "Seconds connected", endedBy: "Ended by",
  },
};

export default async function VoiceLabPage() {
  if (!(await canOpenLab())) notFound();
  const missing = voiceProblems("pre");
  const unset = liveCallProblems("pre");
  // What the second call shares with the first is named above already, and once is enough.
  const allAfter = [...new Set([...voiceProblems("post"), ...liveCallProblems("post")])];
  const unsetAfter = allAfter.filter((problem) => !missing.includes(problem) && !unset.includes(problem));
  const isSignedIn = (await placeOfVisitor()) === "/app/home";
  const owner = await ownerOfVisitor();
  return (
    <SignedIn key={owner} owner={owner}><main className={styles.page}>
      <Link href="/app/lab" prefetch={false} className={styles.back}>
        All tests
      </Link>
      <h1>T1. Live call</h1>
      {missing.length > 0 && (
        <Banner tone="warn">
          <p>A live call is not possible yet. The server’s settings say:</p>
          <ul className={styles.missing}>
            {missing.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Banner>
      )}
      <ol className={styles.steps}>
        <li>Use the phone, with its sound on. Note the credit balance in the Sarvam dashboard.</li>
        <li>Start the call and allow the microphone. Count how often the phone asks.</li>
        <li>Talk for two minutes in Tamil mixed with English. The coach thinks you are Asha, an invented person.</li>
        <li>Note which greeting you hear. A Tamil one means the app’s greeting replaced the dashboard’s.</li>
        <li>Let the coach say goodbye, or hang up. The call ends by itself after three minutes.</li>
        <li>Copy the result, and note the new credit balance.</li>
      </ol>
      <p>
        Asking the coach to move the workout saves nothing here. One or two scripts name a key header, because the
        voice package always sends one. Here it is empty.
      </p>
      <VoiceTest ticket={SAMPLE_TICKET} words={WORDS} />

      <h2>T2. Move the workout by voice</h2>
      {!isSignedIn && (
        <Banner tone="warn">
          <p>This test changes a real workout. Sign in as a sample person first.</p>
        </Banner>
      )}
      {unset.length > 0 && (
        <Banner tone="warn">
          <p>This test also needs:</p>
          <ul className={styles.missing}>
            {unset.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Banner>
      )}
      <ol className={styles.steps}>
        <li>Allow calls from the coach on the home page, and add the three tools to the agent.</li>
        <li>Start the test and ask for each of these, one after the other: “today at 4 PM”, “half past six”, “in one hour”, “tomorrow”, “tomorrow at 7 AM”. Choose other times if one has passed.</li>
        <li>Each must appear here once, with the right time, within 4 seconds of the coach saying it is saved.</li>
        <li>A call lasts three minutes at most. Use a second one if you need it, then copy the result.</li>
      </ol>
      <MoveTest words={MOVE_WORDS} isReady={isSignedIn && unset.length === 0} />

      <h2>T3. The call after a workout</h2>
      {allAfter.length > unsetAfter.length && (
        <Banner tone="warn">
          <p>The second call also needs settings that are named above. Until then it is the short version.</p>
        </Banner>
      )}
      {unsetAfter.length > 0 && (
        <Banner tone="warn">
          <p>Until these are set, the second call is the short version:</p>
          <ul className={styles.missing}>
            {unsetAfter.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Banner>
      )}
      <p>This test has no button. The steps are in agents/post-workout/settings.md, section 7.</p>
    </main></SignedIn>
  );
}
