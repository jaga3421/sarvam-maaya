"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Mark } from "@/components/ui/Mark";
import { Sheet, useKeepSheetOpen } from "@/components/ui/Sheet";
import type { HomeView, WorkoutCard } from "@/contracts/calls";
import { ApiError } from "../api";
import { ChangeTime, Closed } from "./ChangeTime";
import styles from "./home.module.css";
import { type Problem, problemOf } from "./useHome";
import { aboutNothing, aboutToday, dayOf, splitWhen, untilStart } from "./words";
import { useApi } from "../useApi";

interface Props {
  home: HomeView;
  onSaved: (home: HomeView, news: string) => void;
  /** The workout was closed somewhere else, so the page is out of date. */
  onStale: () => void;
}

export function NextWorkout({ home, onSaved, onStale }: Props) {
  const { next, serverNow, timeZone } = home;
  // The sheets keep the workout they were opened for, also when a refresh brings another one.
  const [changing, setChanging] = useState<WorkoutCard | null>(null);
  const [skipping, setSkipping] = useState<WorkoutCard | null>(null);

  const isToday = next?.date === dayOf(serverNow, timeZone);
  const when = next && splitWhen(next.when);
  const today = aboutToday(home);
  const until = untilStart(home);

  return (
    <>
      <section className={`${styles.next} ${isToday ? styles.today : ""}`}>
        {next && when ? (
          <>
            {isToday && <Mark className={styles.figure} />}
            {today && <p className={styles.about}>{today}</p>}
            {/* The key plays the entrance again when the time changes. */}
            <h1 key={next.startAt} className={styles.when}>
              <span className={styles.day}>{when.day}</span>{" "}
              <span className={styles.clock}>
                {when.clock} <small>{when.half}</small>
              </span>
            </h1>
            <p className={styles.kind}>
              <b className={styles.type}>{next.name ?? next.type}</b>
              {next.isOwn && <span>Your own plan</span>}
              {until && <span>{until}</span>}
            </p>
            <ul className={styles.moves}>
              {next.moves.map((move, i) => (
                <li key={i}>
                  <span>{move.name}</span>
                  <b>{move.target}</b>
                </li>
              ))}
            </ul>
            {isToday && !home.restUntil && (
              <Link href="/app/live?start=1" className={styles.start}>
                {next.state === "in_progress" ? "Continue workout" : "Start workout"}
              </Link>
            )}
            {isToday && <Link href="/app/live?log=1" className={styles.did}>I did train</Link>}
            {next.state !== "in_progress" && (
              <div className={styles.actions}>
                <Button tone="plain" onClick={() => setChanging(next)}>
                  Change time
                </Button>
                <Button tone="quiet" onClick={() => setSkipping(next)}>
                  Skip
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            <h1 className={styles.nothing}>Nothing planned.</h1>
            <p>{aboutNothing(home)}</p>
            {!home.restUntil && home.hasInjury && <Link href="/app/settings" className={styles.did}>Open settings</Link>}
          </>
        )}
      </section>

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
      <Sheet open={skipping !== null} title="Skip this workout?" onClose={() => setSkipping(null)}>
        {skipping && (
          <Skip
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
    </>
  );
}

interface SkipProps { workout: WorkoutCard; onKeep: () => void; onSaved: (home: HomeView) => void; onStale: () => void }

function Skip({ workout, onKeep, onSaved, onStale }: SkipProps) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isClosed, setClosed] = useState(false);
  useKeepSheetOpen(busy);

  const skip = async () => {
    setBusy(true);
    setProblem(null);
    try {
      onSaved((await api.decide(workout.id, { action: "skip" })).home);
    } catch (error) {
      setBusy(false);
      setProblem(problemOf(error));
      if (!(error instanceof ApiError) || error.code !== "WORKOUT_CLOSED") return;
      setClosed(true);
      onStale();
    }
  };

  if (isClosed && problem) return <Closed problem={problem} onClose={onKeep} />;

  return (
    <>
      <p>Your streak starts again.</p>
      {problem && <ErrorNote error={problem} />}
      <Button onClick={onKeep} disabled={busy}>
        Keep it
      </Button>
      <Button tone="danger" busy={busy} busyText="Skipping…" onClick={() => void skip()}>
        Skip it
      </Button>
    </>
  );
}
