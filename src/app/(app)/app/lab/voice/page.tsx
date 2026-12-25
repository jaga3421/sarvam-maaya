import Link from "next/link";
import { notFound } from "next/navigation";
import { Banner } from "@/components/ui/Banner";
import styles from "@/features/lab/lab.module.css";
import { SAMPLE_TICKET } from "@/features/lab/sample-ticket";
import { VoiceTest, type VoiceWords } from "@/features/lab/VoiceTest";
import { canOpenLab, voiceProblems } from "@/server/session";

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

export default async function VoiceLabPage() {
  if (!(await canOpenLab())) notFound();
  const missing = voiceProblems("pre");
  return (
    <main className={styles.page}>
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
    </main>
  );
}
