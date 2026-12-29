"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { announce } from "@/components/ui/Status";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import { CallsConsent } from "../consent/CallsConsent";
import { CallIcon, SettingsIcon } from "../frame/icons";
import { STILL_SAVING, STOPPED_TITLE, type Stopped } from "../stopped";
import { ChangeType } from "../workout/ChangeType";
import { ChangeTime } from "./ChangeTime";
import { AnswerLink } from "../live/AnswerLink";
import styles from "./home.module.css";
import { SkipSheet } from "./SkipSheet";
import { TalkNow } from "./TalkNow";
import { stateOf, todayWords, type TodayState } from "./today";
import { TYPE_NAMES } from "./kind-words";
import { dayParts, EASY_DAY } from "./words";

interface Props {
  home: HomeView;
  /** The workout was stopped here because something hurts, and the server may not know it yet. */
  stopped: Stopped;
  onSaved: (home: HomeView, news: string) => void;
  /** Something changed elsewhere, or the consent did, so the page loads again. */
  onStale: () => Promise<void>;
}

const HAS_TIMES: readonly TodayState[] = ["ahead", "started", "done", "free", "rest"];

export function TodayCard({ home, stopped, onSaved, onStale }: Props) {
  const { next, plan, callsConsent } = home;
  // The sheets keep the workout they were opened for, also when a refresh brings another one.
  const [changing, setChanging] = useState<WorkoutCard | null>(null);
  const [skipping, setSkipping] = useState<WorkoutCard | null>(null);
  const [typing, setTyping] = useState<Pick<WorkoutCard, "id" | "type"> | null>(null);
  const [asking, setAsking] = useState(false);

  const isStopped = stopped !== "no";
  const state = stateOf(home);
  const { title, lines } = isStopped ? { title: STOPPED_TITLE, lines: [] } : todayWords(home);
  const { number, month } = dayParts(plan.today.date);
  const did = state === "done" ? home.days.at(-1)?.did ?? [] : [];
  const talk = <Link href="/app/talk" className={styles.start}>Talk to Maaya</Link>;
  const reschedule = next && <Button tone="quiet" onClick={() => setChanging(next)}>Reschedule</Button>;

  const changeType = next && <Button tone="quiet" onClick={() => setTyping(next)}>Change type</Button>;

  return (
    <section className={styles.today} data-tour="today" data-state={isStopped ? "stopped" : state}>
      <div className={styles.head}>
        <p className={styles.date} aria-hidden="true"><b>{number}</b><span>{month}</span></p>
        <h1>{title}</h1>
        {!isStopped && HAS_TIMES.includes(state) && (
          <Link href="/app/settings#times" className={styles.gear} aria-label="Change the times"><SettingsIcon /></Link>
        )}
      </div>

      {isStopped ? <p role="status">{stopped === "saving" && STILL_SAVING}</p> : (
        <>
          {(lines.length > 0 || state === "ahead") && (
            <div className={styles.lines}>
              {lines.map((line) => <p key={line}>{line}</p>)}
              {state === "ahead" && next?.isEasy && <p className={styles.easy}>{EASY_DAY}</p>}
              {state === "ahead" && !callsConsent && (
                <p className={styles.off}>Calls are off. <Button tone="quiet" onClick={() => setAsking(true)}>Turn on</Button></p>
              )}
            </div>
          )}

          {state === "ringing" && <AnswerLink callId={home.activeCall!.id} className={styles.start}>Answer</AnswerLink>}
          {state === "ahead" && (
            <>
              <div className={styles.pair}>
                <TalkNow kind="pre_workout" hasConsent={callsConsent} onChange={onStale}><Calling>Talk now</Calling></TalkNow>
                <Link href="/app/talk?log=today" className={styles.other} data-tour="workout-done">Workout done</Link>
              </div>
              <div className={styles.small}>
                <Link href="/app/live?start=1">Start workout</Link>
                {changeType}
                {reschedule}
                <Button tone="quiet" onClick={() => setSkipping(next)}>Skip</Button>
              </div>
            </>
          )}
          {state === "started" && (
            <>
              <div className={styles.pair}>
                <Link href="/app/live?start=1" className={styles.start}>Go on</Link>
                <Link href="/app/talk?log=today" className={styles.other} data-tour="workout-done">Workout done</Link>
              </div>
              {/* Only until the first set is saved. */}
              {home.canTell && <div className={styles.small}>{changeType}</div>}
            </>
          )}
          {state === "done" && (
            <>
              {did.length > 0 ? (
                <ul className={styles.moves}>
                  {did.map((move, index) => <li key={index}><span>{move.name}</span><b>{move.amounts}</b></li>)}
                </ul>
              ) : home.shortCall && <p>No sets saved yet. Tell Maaya what you did.</p>}
              <div className={styles.pair}>
                <TalkNow kind="post_workout" hasConsent={callsConsent} onChange={onStale}><Calling>Talk about it</Calling></TalkNow>
              </div>
            </>
          )}
          {(state === "free" || state === "rest") && <div className={styles.pair}>{talk}{reschedule}</div>}
          {state === "nothing" && (
            <div className={styles.pair}>
              {talk}
              {home.hasInjury && <Link href="/app/settings" className={styles.other}>Open settings</Link>}
            </div>
          )}
        </>
      )}

      <Sheet open={changing !== null} title="Change time" onClose={() => setChanging(null)}>
        {changing && (
          <ChangeTime
            workout={changing}
            home={home}
            onStale={onStale}
            onClose={() => setChanging(null)}
            onSaved={(saved, news) => {
              setChanging(null);
              onSaved(saved, news);
            }}
          />
        )}
      </Sheet>
      <Sheet open={typing !== null} title="Change type" onClose={() => setTyping(null)}>
        {typing && (
          <ChangeType
            workout={typing}
            onStale={onStale}
            onChanged={(changed, isAsAsked) => {
              setTyping(isAsAsked ? null : changed);
              if (isAsAsked) announce(`Changed to ${TYPE_NAMES[changed.type].toLowerCase()}.`);
              void onStale();
            }}
          />
        )}
      </Sheet>
      <Sheet open={skipping !== null} title="Skip this workout?" onClose={() => setSkipping(null)}>
        {skipping && (
          <SkipSheet
            workout={skipping}
            onKeep={() => setSkipping(null)}
            onStale={onStale}
            onSaved={(saved) => {
              setSkipping(null);
              onSaved(saved, "Workout skipped.");
            }}
          />
        )}
      </Sheet>
      <CallsConsent
        open={asking}
        onClose={() => setAsking(false)}
        onAnswer={(granted) => {
          setAsking(false);
          if (granted) onStale();
        }}
      />
    </section>
  );
}

const Calling = ({ children }: { children: string }) => <span className={styles.calling}><CallIcon />{children}</span>;
