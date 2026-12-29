"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { ChipGroup } from "@/components/ui/ChipGroup";
import { Field } from "@/components/ui/Field";
import type { DocumentDraft, DocumentKind } from "@/contracts/documents";
import { FromPhoto } from "../documents/FromPhoto";
import { PhotoSwitch } from "../documents/PhotoSwitch";
import styles from "./lab.module.css";

export interface TryWords { title: string; kind: string; kinds: Record<DocumentKind, string>; typing: string; draft: string; consent: string }

/** The photo part as people get it, inside a form of its own, with the switch that Settings will have. */
export function PhotoTry({ words }: { words: TryWords }) {
  const [kind, setKind] = useState<DocumentKind>("measurements");
  const [typed, setTyped] = useState("");
  const [draft, setDraft] = useState<DocumentDraft | null>(null);
  return (
    <Card className={styles.stack}>
      <h2>{words.title}</h2>
      <ChipGroup label={words.kind} options={(["measurements", "plan", "log"] as const).map((value) => ({ value, label: words.kinds[value] }))} value={kind} onChange={setKind} />
      <Field label={words.typing} value={typed} onChange={(event) => setTyped(event.target.value)} />
      <FromPhoto key={kind} kind={kind} onDraft={setDraft} />
      {draft && <div><h3>{words.draft}</h3><pre className={styles.report}>{JSON.stringify(draft, null, 2)}</pre></div>}
      <h3>{words.consent}</h3>
      <PhotoSwitch />
    </Card>
  );
}
