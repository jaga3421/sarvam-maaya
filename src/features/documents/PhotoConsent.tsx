"use client";

import { useContext } from "react";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import type { DocumentKind } from "@/contracts/documents";
import { DOCUMENT_DEMO_TEXT, DOCUMENT_TEXT, DOCUMENT_WHERE_TEXT } from "@/domain/notices";
import { HasAccount } from "../useApi";
import styles from "./documents.module.css";

const WHAT: Record<DocumentKind, string> = { measurements: "your body measurements", plan: "the exercises", log: "your exercises and sets" };

interface Props {
  kind: DocumentKind;
  /** What is waiting to be sent, when the consent was taken back meanwhile. */
  chosen: "photo" | "PDF" | null;
  open: boolean;
  onClose: () => void;
  onAgree: () => void;
}

/** Asked before the first photo. Only a tap on the first button agrees. */
export function PhotoConsent({ kind, chosen, open, onClose, onAgree }: Props) {
  const hasAccount = useContext(HasAccount);
  return (
    <Sheet open={open} title="Read it from a photo?" onClose={onClose}>
      <div className={styles.words}>
        <p>{DOCUMENT_WHERE_TEXT} She takes only {WHAT[kind]}, and we do not keep the photo.</p>
        <p>{DOCUMENT_TEXT}</p>
        <p>Cover names, ID numbers and anything you do not want to send.</p>
        {!hasAccount && <p><strong>{DOCUMENT_DEMO_TEXT}</strong></p>}
      </div>
      <div className={styles.words}>
        <Button onClick={onAgree}>{chosen ? `Use this ${chosen}` : "Choose a photo"}</Button>
        <Button tone="plain" onClick={onClose}>{kind === "plan" ? "Not now" : "I will type it"}</Button>
      </div>
    </Sheet>
  );
}
