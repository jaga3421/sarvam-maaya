import Link from "next/link";
import { Banner } from "@/components/ui/Banner";
import { notFound } from "next/navigation";
import styles from "@/features/lab/lab.module.css";
import { PushTest, type PushWords } from "@/features/lab/PushTest";
import { SignedIn } from "@/features/SignedIn";
import { canOpenLab, ownerOfVisitor, placeOfVisitor } from "@/server/session";

const WORDS: PushWords = {
  subscribe: "Turn on notifications here",
  subscribing: "Turning on…",
  subscribed: "This device can ring now.",
  refused: "Notifications did not turn on. Allow them in the settings of the phone or browser. An iPhone needs the installed app.",
  ring: "Ring in 20 seconds",
  asking: "Asking…",
  waiting: "Lock the phone now. The coach rings in about 20 seconds.",
  restart: "Start again",
  arrived: "Rings on the locked phone",
  arrivedHint: "Count those that came within 10 seconds of the planned time.",
  opened: "Did a tap open the call?",
  yes: "Yes",
  no: "No",
  report: {
    title: "Result",
    copy: "Copy the result",
    copied: "Copied",
    copyFailed: "Could not copy. Select the text instead.",
    name: "T5a push",
    device: "Device",
    installed: "Installed app",
    permission: "Notifications",
    ring: "Ring",
    status: "push service status",
    noStatus: "none",
    arrived: "Arrived in time",
    opened: "Tap opened the call",
    unknown: "not answered",
  },
};

export default async function PushLabPage() {
  if (!(await canOpenLab())) notFound();
  const isSignedIn = (await placeOfVisitor()) !== null;
  const owner = await ownerOfVisitor();
  return (
    <SignedIn key={owner} owner={owner}><main className={styles.page}>
      <Link href="/app/lab" className={styles.back}>Back to the lab</Link>
      <h1>T5a. Push</h1>
      <ol className={styles.steps}>
        <li>On an iPhone, open the installed app from its icon.</li>
        <li>Open Home and let the coach call you, if you have not yet.</li>
        <li>Turn on notifications here, then tap the ring button and lock the phone at once.</li>
        <li>Tap the notification. End the call or let it ring out, which takes a minute, then come back here.</li>
        <li>Do this three times, answer the two questions and copy the result.</li>
      </ol>
      <p>Passed when three of three arrive within 10 seconds and a tap opens the call. A status of 201 means the push service took it.</p>
      {isSignedIn ? <PushTest words={WORDS} /> : (
        <Banner tone="warn">
          <p>Nobody is signed in, so there is nobody to ring. <Link href="/login">Choose a sample person</Link> first, then come back here.</p>
        </Banner>
      )}
    </main></SignedIn>
  );
}
