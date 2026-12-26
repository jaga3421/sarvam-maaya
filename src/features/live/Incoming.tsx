"use client";

import { type Dispatch, useEffect, useState } from "react";
import { FocusHeading } from "@/components/ui/FocusHeading";
import type { CallCard } from "@/contracts/calls";
import type { RespondRequest } from "@/contracts/calls";
import { startRinging } from "@/live/sound";
import { ApiError } from "../api";
import { problemOf } from "../home/useHome";
import { sayMoved } from "../home/words";
import { Coach } from "./Coach";
import styles from "./live.module.css";
import type { LiveEvent } from "./state";
import { useApi } from "../useApi";

interface Props { call: CallCard; dispatch: Dispatch<LiveEvent>; onAnswer: () => void }

export function Incoming({ call, dispatch, onAnswer }: Props) {
  const api = useApi();
  const [saving, setSaving] = useState<RespondRequest["choice"] | null>(null);
  const [problem, setProblem] = useState("");
  const isFirst = call.kind !== "post_workout";

  useEffect(() => startRinging(), []);

  const respond = async (choice: RespondRequest["choice"]) => {
    setSaving(choice);
    setProblem("");
    try {
      const { moved, ringsAt, home } = await api.respond(call.id, { choice });
      const note = moved ? sayMoved(moved, home.timeZone)
        : ringsAt ? `Okay. I will call again at ${ringsAt}.` : "Okay. Tap Call coach now when you are ready.";
      dispatch({ type: "putOff", note, workout: home.next });
    } catch (error) {
      setSaving(null);
      setProblem(problemOf(error).message);
      if (!(error instanceof ApiError) || error.code !== "CALL_CLOSED") return;
      const { call: now } = await api.getCall(call.id);
      dispatch({ type: "gone", call: now });
    }
  };

  return (
    <main className={`${styles.dark} ${styles.incoming}`}>
      <div className={styles.who}>
        <FocusHeading>Coach is calling</FocusHeading>
        <p>{isFirst ? `Before your workout, ${call.workout.when}` : call.workout.state === "done" ? "After your workout" : "About today"}</p>
      </div>
      <Coach isRinging />
      <div className={styles.answers}>
        <p role="alert" className={styles.problem}>{problem}</p>
        <button type="button" className={styles.answer} onClick={onAnswer} disabled={saving !== null}>
          Answer
        </button>
        {call.usesMic && <p className={styles.small}>Uses your microphone.</p>}
        <div className={styles.pair}>
          <button type="button" className={styles.option} onClick={() => void respond("later")} disabled={saving !== null} aria-busy={saving === "later" || undefined}>
            Later
          </button>
          {isFirst && (
            <button type="button" className={styles.option} onClick={() => void respond("tomorrow")} disabled={saving !== null} aria-busy={saving === "tomorrow" || undefined}>
              Tomorrow
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
