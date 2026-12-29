"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/ErrorNote";
import { Sheet, useKeepSheetOpen } from "@/components/ui/Sheet";
import { type Problem, problemOf } from "../home/useHome";
import { leave } from "../leave";
import { clearSaved } from "../onboarding/storage";
import { useApi } from "../useApi";
import type { Here } from "./AppFrame";
import styles from "./frame.module.css";
import { MenuIcon } from "./icons";

interface Props { here: Here; isDemo: boolean; hasAccount: boolean }

export function Menu({ here, isDemo, hasAccount }: Props) {
  const [isOpen, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className={styles.menu} aria-label="Menu" aria-haspopup="dialog" onClick={() => setOpen(true)}><MenuIcon /></button>
      <Sheet open={isOpen} title="Menu" onClose={close}>
        {isOpen && <Places here={here} isDemo={isDemo} hasAccount={hasAccount} onClose={close} />}
      </Sheet>
    </>
  );
}

/** The tour starts by itself on a page that loads with this. */
function showTour(): void {
  try {
    sessionStorage.setItem("maaya.tour", "1");
  } catch { /* then home opens, and the tour only comes for somebody who has not seen it */ }
  window.location.replace("/app/home");
}

/** `replace` everywhere: the open sheet has an entry in the history, and the next page takes its place. */
function Places({ here, isDemo, hasAccount, onClose }: Props & { onClose: () => void }) {
  const api = useApi();
  const [isLeaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useKeepSheetOpen(isLeaving);

  const signOut = async () => {
    setLeaving(true);
    setProblem(null);
    try {
      await leave(api);
      clearSaved();
    } catch (error) {
      setProblem(problemOf(error));
      setLeaving(false);
    }
  };

  return (
    <>
      <ul className={styles.places}>
        <li>
          {here === "settings" ? <button type="button" onClick={onClose}>About me</button> : <Link href="/app/settings" replace>About me</Link>}
        </li>
        <li><button type="button" onClick={showTour}>Show the tour again</button></li>
        <li><Link href="/app/onboarding?again=1" replace>See the introduction again</Link></li>
        <li>
          {here === "form-check" ? <button type="button" className={styles.quiet} onClick={onClose}>Form check (coming soon)</button>
            : <Link href="/app/form-check" replace className={styles.quiet}>Form check (coming soon)</Link>}
        </li>
      </ul>
      {!hasAccount && !isDemo && <p>You are a guest. After you leave, nobody can open this plan again.</p>}
      {problem && <ErrorNote error={problem} />}
      <Button tone="plain" busy={isLeaving} busyText={hasAccount ? "Logging out…" : "Leaving…"} onClick={() => void signOut()}>
        {hasAccount ? "Log out" : "Switch person"}
      </Button>
    </>
  );
}
