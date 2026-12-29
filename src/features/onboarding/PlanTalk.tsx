import { type RefObject, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { FORM_WORDS } from "@/contracts/forms";
import type { ProfileSaved } from "@/contracts/profile";
import type { FormFields } from "@/domain/form-fields";
import { type Problem, problemOf } from "../home/useHome";
import { PainAdvice } from "../pain/PainAdvice";
import { PlanDays } from "../plan/PlanDays";
import { LiveTalk } from "../talk/LiveTalk";
import { useApi } from "../useApi";
import styles from "./onboarding.module.css";
import { changeOf, piecesOf, type PlanChange } from "./plan-talk";
import type { useLiveTalk } from "../talk/useLiveTalk";

interface Props {
  data: ProfileSaved;
  /** The voice agent is set up. */
  canCallLive: boolean;
  isReading: boolean;
  change: PlanChange | null;
  news: string;
  problem: Problem | null;
  isSaving: boolean;
  onCall: () => void;
  onSave: () => void;
  onKeep: () => void;
}

/** The plan that Maaya made, and a call to talk it over. */
export function PlanTalk({ data, canCallLive, isReading, change, news, problem, isSaving, onCall, onSave, onKeep }: Props) {
  return (
    <section className={styles.planned} aria-labelledby="your-plan">
      <h2 id="your-plan">Your workout plan</h2>
      <PlanDays {...data} />
      {(canCallLive || change || news) && (
        <Card className={styles.last}>
          <h2>{change ? "Change your plan like this?" : "Do you want to talk about this plan with Maaya?"}</h2>
          <div role="status">
            {isReading && <p>Looking at what you asked for…</p>}
            {!isReading && news && <p>{news}</p>}
          </div>
          {problem && <ErrorNote error={problem} />}
          {change ? (
            <>
              <ul className={styles.wishes}>{change.lines.map((line) => <li key={line}>{line}</li>)}</ul>
              <Button busy={isSaving} busyText="Changing your plan…" onClick={onSave}>Yes, change it</Button>
              <Button tone="quiet" disabled={isSaving} onClick={onKeep}>Keep my plan as it is</Button>
            </>
          ) : canCallLive && (
            <>
              <p>Tell her what you want to change: your days off, the time, what you have, or your goal. After the call you see the changes and say yes.</p>
              <Button busy={isReading} onClick={onCall}>Talk to Maaya</Button>
            </>
          )}
        </Card>
      )}
    </section>
  );
}

type Live = ReturnType<typeof useLiveTalk>;
/** The call itself, over the whole page. */
export function PlanCall({ live, when, meter, onAgain, onClose }: { live: Live; when: string | null; meter: RefObject<HTMLDivElement | null>; onAgain: () => void; onClose: () => void }) {
  return live.call && <LiveTalk call={live.call} when={when} meter={meter} backText="Back to my plan" onMute={live.toggleMute} onHangUp={live.hangUp} onAgain={onAgain} onClose={onClose} />;
}

/** Reads the wishes out of what the person said in the call, and saves them after a yes. */
export function useWishes(data: ProfileSaved | null, onSaved: (saved: ProfileSaved) => void) {
  const api = useApi();
  const said = useRef<string[]>([]);
  const [isReading, setReading] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [change, setChange] = useState<PlanChange | null>(null);
  const [isUrgent, setUrgent] = useState(false);
  const [news, setNews] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);

  const read = async () => {
    const pieces = piecesOf(said.current, FORM_WORDS);
    said.current = [];
    if (pieces.length === 0 || !data) return;
    setReading(true);
    setNews("");
    setProblem(null);
    try {
      const { signal } = new AbortController();
      const told: FormFields[] = [];
      for (const words of pieces) {
        const replies = await Promise.all((["training", "times"] as const).map((page) => api.readForm({ page, words, timeZone: data.profile.timeZone }, signal)));
        if (replies.some((reply) => reply.isUrgent)) return setUrgent(true);
        told.push(...replies.map(({ fields }) => fields));
      }
      // The call can have saved pain or another time meanwhile.
      const { profile } = await api.getProfile();
      const found = changeOf(profile ?? data.profile, told, new Date().toISOString());
      setChange(found);
      if (!found) setNews("You asked for no change, so your plan stays as it is.");
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setReading(false);
    }
  };
  const save = async () => {
    if (!change) return;
    setSaving(true);
    setProblem(null);
    try {
      onSaved(await api.saveProfile(change.profile));
      setChange(null);
      setNews("Your plan is changed.");
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setSaving(false);
    }
  };
  return {
    isReading, isSaving, change, news, problem, read, save,
    hear: (text: string) => void said.current.push(text),
    keep: () => { setChange(null); setNews("Your plan stays as it is."); },
    advice: isUrgent ? <PainAdvice pain={{ area: "other", urgent: true }} onClose={() => setUrgent(false)} onStop={null} /> : null,
  };
}
