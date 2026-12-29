"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";
import type { HomeView } from "@/contracts/calls";
import type { PlanDraft } from "@/contracts/documents";
import type { ProfileView } from "@/contracts/profile";
import type { AccountView } from "@/contracts/session";
import { PRIVACY_TEXTS } from "@/domain/notices";
import type { Id, Profile } from "@/domain/types";
import { ApiError } from "../api";
import { CallsConsent } from "../consent/CallsConsent";
import { TYPE_NAMES } from "../home/kind-words";
import { type Problem, problemOf } from "../home/useHome";
import { aboutNothing } from "../home/words";
import { leave } from "../leave";
import { clearSaved } from "../onboarding/storage";
import { PhotoSwitch } from "../documents/PhotoSwitch";
import { OwnPlan } from "../own-plan/OwnPlan";
import { PlanReview } from "../own-plan/PlanReview";
import { PainAdvice } from "../pain/PainAdvice";
import { AREA_LABELS, type Pain, PainQuestions } from "../pain/PainQuestions";
import { ReportNote } from "../pain/ReportNote";
import { sendPain } from "../pain/send";
import { InstallNote } from "../push/InstallNote";
import { Notifications } from "../push/Notifications";
import { PhoneSteps } from "../push/PhoneSteps";
import { isReadyHere, onPermission, permission } from "../push/subscription";
import { resumeUnsent } from "../unsent";
import { ChangePassword, KeepGuest } from "./Account";
import { hasLostResistance, type Part, withCleared } from "./edit";
import { DeleteEverything } from "./DeleteEverything";
import { EditPart } from "./EditPart";
import styles from "./settings.module.css";
import { sayBodySaved, sayPart, TITLES } from "./words";
import { useApi } from "../useApi";
import { NEEDS_WEIGHTS } from "../workout/ChangeType";

type Place = "account" | "you" | "training" | "plan" | "injuries" | "calls" | "demo";
interface Data { view: ProfileView; home: HomeView }

const YOU: Part[] = ["name", "language", "body", "food"];
const TRAINING: Part[] = ["experience", "equipment", "goals", "times"];

/** "Your plan is updated", and what comes next. */
const sayPlan = (home: HomeView): string =>
  `Your plan is updated. ${home.next ? `Next workout: ${TYPE_NAMES[home.next.type].toLowerCase()}, ${home.next.when}.` : aboutNothing(home)}`;

export function Settings({ owner, account }: { owner: string; /** Null when there are no accounts here. */ account: AccountView | null }) {
  const api = useApi();
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [news, setNews] = useState<{ place: Place; text: string } | null>(null);
  /** What went wrong, beside what was tapped. */
  const [trouble, setTrouble] = useState<{ place: Place; problem: Problem } | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Beside `busy`, because taking the consent back does not wait for anything else. */
  const [isStopping, setStopping] = useState(false);
  const [asking, setAsking] = useState<"pain" | "calls" | "delete" | "keep" | "password" | null>(null);
  const [pain, setPain] = useState<Pain | null>(null);
  const [page, setPage] = useState<PlanDraft | null>(null);
  const [hasReviewed, setReviewed] = useState(false);

  /** Counts the saved answers about calls, so that a page read before one does not put the old answer back. */
  const answers = useRef(0);
  const load = useCallback(async () => {
    const before = answers.current;
    try {
      const [view, home] = await Promise.all([api.getProfile(), api.getHome()]);
      const isOlder = before !== answers.current;
      setData((now) => now && isOlder
        ? { view: { ...view, consents: now.view.consents }, home: { ...home, callsConsent: now.home.callsConsent } } : { view, home });
      setProblem(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === "NOT_SIGNED_IN") return;   // the API client opens the sign-in page
      setProblem(problemOf(error));
    }
  }, [api]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [load]);
  // A report that an earlier page could not send can change the injuries here.
  useEffect(() => resumeUnsent(owner, () => void load()), [owner, load]);

  // On a phone the words about a change can be below the screen, and they say why the plan is another one now.
  const newsPlace = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!news) return;
    const show = () => newsPlace.current?.scrollIntoView({ block: "nearest" });
    show();
    // A sheet that closes goes one step back in the history, and then the browser puts the page back where it was.
    const again = () => requestAnimationFrame(() => requestAnimationFrame(show));
    window.addEventListener("popstate", again);
    const timer = setTimeout(() => window.removeEventListener("popstate", again), 1_000);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", again);
    };
  }, [news]);

  // The rows are only there after loading, so the browser could not go to "#times" by itself.
  const isLoaded = !!data?.view.profile;
  useEffect(() => {
    const row = isLoaded && location.hash === "#times" ? document.getElementById("times") : null;
    row?.scrollIntoView({ block: "center" });
    row?.querySelector("button")?.focus({ preventScroll: true });
  }, [isLoaded]);

  if (pain) return <PainAdvice pain={pain} onClose={() => setPain(null)} onStop={null} />;
  if (!data?.view.profile) {
    return (
      <main className={styles.settings} aria-busy={!problem}>
        <h1>Settings</h1>
        {problem ? <ErrorNote error={problem} onRetry={() => void load()} /> : <><Skeleton height="14rem" /><Skeleton height="18rem" /></>}
      </main>
    );
  }
  const { view, home } = data;
  const profile = view.profile!;

  const showPlan = (next: HomeView) => {
    setData((now) => now && { ...now, home: next });
    setNews({ place: "plan", text: sayPlan(next) });
    void load();
  };
  if (page) {
    return (
      <main className={styles.settings}>
        <PlanReview draft={page} profile={profile} isOwn={!!view.ownPlan} onClose={() => setPage(null)}
          onSaved={(next) => { setPage(null); showPlan(next); }} />
      </main>
    );
  }

  const accept = (next: Profile, nextHome: HomeView) =>
    setData((now) => now && { view: { ...now.view, profile: next }, home: nextHome });
  const act = async (place: Place, name: string, work: () => Promise<void>) => {
    setBusy(name);
    setTrouble(null);
    setNews(null);
    try {
      await work();
    } catch (error) {
      setTrouble({ place, problem: problemOf(error) });
    }
    setBusy(null);
  };
  const clear = (id: Id) => act("injuries", id, async () => {
    const fresh = (await api.getProfile()).profile ?? profile;
    const saved = await api.saveProfile(withCleared(fresh, id));
    accept(saved.profile, saved.home);
    setNews({ place: "injuries", text: sayPlan(saved.home) });
  });
  const showCalls = (consents: ProfileView["consents"]) => {
    answers.current++;
    setData((now) => now && { home: { ...now.home, callsConsent: consents.calls?.granted ?? false }, view: { ...now.view, consents } });
  };
  const stopCalls = async () => {
    setStopping(true);
    setTrouble(null);
    setNews(null);
    try {
      showCalls((await api.setConsent({ kind: "calls", granted: false })).consents);
    } catch (error) {
      setTrouble({ place: "calls", problem: problemOf(error) });
    }
    setStopping(false);
  };
  const isBusy = busy !== null || isStopping;
  /** Also what "Log out" does. */
  const signOut = (place: Place) => act(place, place, async () => {
    await leave(api);
    clearSaved();
  });
  const report = async (told: Pain) => {
    const saved = sendPain(owner, { ...told, source: "setup" }, home.next?.id ?? null, () => void load());
    // Urgent advice does not wait for the connection.
    if (!told.urgent) await saved;
    setNews(null);
    setAsking(null);
    setPain(told);
  };

  const note = (place: Place) => (
    <>
      <div ref={news?.place === place ? newsPlace : undefined} role="status" className={styles.news}>{news?.place === place && <Banner><p>{news.text}</p></Banner>}</div>
      {trouble?.place === place && <ErrorNote error={trouble.problem} />}
    </>
  );
  const rows = (parts: Part[]) => (
    <ul className={styles.rows}>
      {parts.map((name) => (
        <li key={name} id={name}>
          <div>
            <h3>{TITLES[name]}</h3>
            {sayPart(name, profile).map((line) => <p key={line}>{line}</p>)}
          </div>
          <Button tone="plain" aria-label={`Change: ${TITLES[name]}`} onClick={() => setPart(name)}>Change</Button>
        </li>
      ))}
    </ul>
  );
  const open = profile.injuries.filter(({ cleared }) => !cleared);
  const isOn = view.consents.calls?.granted ?? false;

  return (
    <main className={styles.settings}>
      <h1>Settings</h1>
      <ReportNote />

      {account && (
        <Section title="Account">
          {note("account")}
          {account.isGuest ? (
            <>
              <p>You are a guest. After you sign out, nobody can open this plan again.</p>
              {view.kind === "fresh" ? (
                <>
                  <p>Make an account to keep it and to use it on another phone.</p>
                  <Button tone="plain" disabled={isBusy} onClick={() => setAsking("keep")}>Make an account</Button>
                </>
              ) : <p>Want your own plan? Tap “Switch person” below, then “Log in or sign up instead”. Your account starts fresh, without the days of {profile.displayName}.</p>}
            </>
          ) : (
            <>
              {account.email && <p>You are logged in as <strong>{account.email}</strong>.</p>}
              {account.email && <Button tone="plain" disabled={isBusy} onClick={() => setAsking("password")}>Change password</Button>}
              <Button tone="plain" busy={busy === "account"} busyText="Logging out…" disabled={isBusy} onClick={() => void signOut("account")}>Log out</Button>
            </>
          )}
        </Section>
      )}

      <Section title="You">
        {rows(YOU)}
        {note("you")}
      </Section>

      <Section title="Training">
        {rows(TRAINING)}
        {note("training")}
      </Section>

      <Section title="Plan from paper">
        {note("plan")}
        <OwnPlan isOwn={!!view.ownPlan} takesFocus={hasReviewed} onBack={showPlan}
          onDraft={(draft) => { setNews(null); setReviewed(true); setPage(draft); }} />
      </Section>

      <Section title="Injuries">
        {open.length === 0 ? <p>Nothing hurts right now.</p> : (
          <ul className={styles.rows}>
            {open.map(({ id, area }) => (
              <li key={id}>
                <h3>{AREA_LABELS[area]}</h3>
                <Button tone="plain" aria-label={`${AREA_LABELS[area]}: it feels fine now`} busy={busy === id} busyText="Saving…"
                  disabled={isBusy} onClick={() => void clear(id)}>It feels fine now</Button>
              </li>
            ))}
          </ul>
        )}
        {note("injuries")}
        <Button tone="plain" disabled={isBusy} onClick={() => setAsking("pain")}>Add</Button>
      </Section>

      <Section title="Calls">
        <label className={styles.switch}>
          <span>Maaya may call me</span>
          <input
            type="checkbox" role="switch" checked={isOn} aria-disabled={isStopping || (!isOn && isBusy) || undefined}
            onChange={() => {
              if (isStopping) return;
              if (isOn) return void stopCalls();
              if (isBusy) return;
              setTrouble(null);
              setAsking("calls");
            }}
          />
        </label>
        <p role="status">{isOn ? "Maaya is your AI gym buddy. She calls you before and after a workout." : "Maaya will not call. You can still read the short version."}</p>
        {note("calls")}
      </Section>

      {/* Read again after the sheet, where the answer can change. */}
      <Section title="Photos">
        <PhotoSwitch key={part === "body" ? "open" : "closed"} />
      </Section>

      <Section title="Notifications">
        <Ringing isReady={view.devices.length > 0} onReady={() => void load()} />
        <PhoneSteps hasTip />
        <InstallNote />
      </Section>

      {account?.isGuest !== false && <Section title="Demo">
        <p>Try Maaya as somebody else. You sign out here first.</p>
        {note("demo")}
        <Button tone="plain" busy={busy === "demo"} busyText="Leaving…" disabled={isBusy} onClick={() => void signOut("demo")}>Switch person</Button>
      </Section>}

      <Section title="About">
        <p>Maaya is an AI, not a person.</p>
        <p>Exercise and food tips are general. They are not medical advice.</p>
      </Section>

      <Section title="Privacy">
        {PRIVACY_TEXTS.map((text) => <p key={text}>{text}</p>)}
      </Section>

      <Section title="Delete my data">
        <p>Remove your profile, workouts, calls and sign-in from Maaya.</p>
        <Button tone="danger" disabled={isBusy} onClick={() => setAsking("delete")}>Delete my data</Button>
      </Section>

      <Sheet open={part !== null} title={part ? TITLES[part] : ""} onClose={() => setPart(null)}>
        {part && (
          <EditPart
            part={part}
            profile={profile}
            onSaved={(saved, before) => {
              accept(saved.profile, saved.home);
              setTrouble(null);
              const lost = hasLostResistance(before, saved.profile)
                ? ` ${NEEDS_WEIGHTS} So your plan has no days with weights now.` : "";
              setNews(YOU.includes(part) ? { place: "you", text: part === "body" ? sayBodySaved(before, saved.profile) : "Saved." } : { place: "training", text: sayPlan(saved.home) + lost });
              setPart(null);
            }}
          />
        )}
      </Sheet>
      <Sheet open={asking === "pain"} title="What hurts?" onClose={() => setAsking(null)}>
        {asking === "pain" && <PainQuestions onReport={report} />}
      </Sheet>
      <Sheet open={asking === "delete"} title="Delete everything?" onClose={() => setAsking(null)}>
        {asking === "delete" && <DeleteEverything owner={owner} onKeep={() => setAsking(null)} />}
      </Sheet>
      {account && (
        <>
          <Sheet open={asking === "keep"} title="Make an account" onClose={() => setAsking(null)}>
            {asking === "keep" && <KeepGuest account={account} name={profile.displayName} />}
          </Sheet>
          <Sheet open={asking === "password"} title="Change password" onClose={() => setAsking(null)}>
            {asking === "password" && <ChangePassword account={account} onDone={() => {
              setAsking(null);
              setTrouble(null);
              setNews({ place: "account", text: "Your password is changed. Every other device is logged out." });
            }} />}
          </Sheet>
        </>
      )}
      <CallsConsent
        open={asking === "calls"}
        onClose={() => setAsking(null)}
        onSaved={showCalls}
        onAnswer={(granted) => {
          setAsking(null);
          if (granted) void load();
        }}
      />
    </main>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={styles.section}>
    <h2>{title}</h2>
    {children}
  </section>
);

function Ringing({ isReady, onReady }: { isReady: boolean; onReady: () => void }) {
  const state = useSyncExternalStore(onPermission, permission, () => null);
  if (isReadyHere(isReady) && state === "granted") return <p>Notifications are on. Maaya can ring this device when the app is closed.</p>;
  return <Notifications onReady={onReady} />;
}
