"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { MicButton } from "@/components/ui/MicButton";
import type { FormFields, FormPage } from "@/domain/form-fields";
import { FORM_KEEPS_TEXT, FORM_VOICE_TEXT } from "@/domain/notices";
import type { LanguageCode } from "@/domain/types";
import { useFormVoice, type VoiceStep } from "./useFormVoice";
import styles from "./voice.module.css";

interface Props {
  page: FormPage;
  language: LanguageCode;
  timeZone: string;
  /** Something that one can say on this page. */
  example: string;
  /**
   * Only what is new, and nothing that was filled in by hand meanwhile. For that a page marks its fields: see
   * `namesAt` in touched.ts. Gives back those that can be seen there now.
   */
  onFields: (fields: FormFields) => FormFields;
  /** Words such as chest pain. The microphone is off already. Show the fixed advice now. */
  onUrgent: () => void;
}

const TITLES: Record<VoiceStep, string> = {
  ready: "",
  asking: "Opening the microphone…",
  listening: "Listening. Just talk, we fill it in.",
  finishing: "The microphone is off.",
};

/** The microphone of a form, and its panel at the lower edge. Another page of the form starts anew. */
export const FormVoice = (props: Props) => <Voice key={props.page} {...props} />;

function Voice({ example, ...rest }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const mic = useRef<HTMLButtonElement>(null);
  const { step, isWriting, news, tap } = useFormVoice({ ...rest, onLevel: (level) => panel.current?.style.setProperty("--level", level.toFixed(2)) });
  const isOpen = step !== "ready";

  // The panel lies over the page, so the page gets as much more room, and the field with the focus moves above it.
  useEffect(() => {
    const [box, root] = [panel.current, document.documentElement];
    if (!isOpen || !box) return;
    // After the browser has scrolled by itself.
    const show = () => requestAnimationFrame(() => {
      const field = document.activeElement;
      const covered = field?.matches("input, select, textarea") ? field.getBoundingClientRect().bottom + 12 - box.getBoundingClientRect().top : 0;
      if (box.isConnected && covered > 0) window.scrollBy(0, covered);
    });
    const size = new ResizeObserver(() => {
      root.style.setProperty("--voice-panel", `${box.offsetHeight}px`);
      show();
    });
    size.observe(box);
    document.addEventListener("focusin", show);
    return () => {
      size.disconnect();
      document.removeEventListener("focusin", show);
      root.style.removeProperty("--voice-panel");
    };
  }, [isOpen]);

  const stop = () => {
    // The button goes away, and the keyboard has to stay somewhere.
    mic.current?.focus({ preventScroll: true });
    tap();
  };

  return (
    <section className={styles.voice} aria-label="Voice input">
      {/* The words are a part of the button, for a finger. */}
      <label className={styles.top}>
        <MicButton ref={mic} isOn={step === "asking" || step === "listening"} isBusy={step === "finishing"} label="Use your voice" onClick={tap} />
        <span aria-hidden="true">Use your voice</span>
      </label>
      <p>Say: “{example}”</p>
      <div role="status" className={styles.unseen}>{TITLES[step]}</div>
      <div role="status" className={isOpen ? styles.unseen : styles.news}>{news}</div>
      <p className={styles.soft}>{FORM_VOICE_TEXT}</p>
      <p className={styles.soft}>{FORM_KEEPS_TEXT}</p>
      {isOpen && (
        <div ref={panel} className={styles.panel}>
          <div className={styles.level} aria-hidden="true"><span /></div>
          <div className={styles.text} aria-hidden="true">
            <p className={styles.title}>{TITLES[step]}</p>
            <p>{isWriting ? "Writing it down…" : news}</p>
          </div>
          <Button tone="plain" busy={step === "finishing"} onClick={stop}>Stop</Button>
        </div>
      )}
    </section>
  );
}
