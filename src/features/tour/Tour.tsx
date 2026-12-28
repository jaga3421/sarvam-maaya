"use client";

import { type CSSProperties, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useApi } from "../useApi";
import { startsTour, type Step, stepsOn, TOUR_KEY } from "./steps";
import styles from "./tour.module.css";

interface Props { owner: string; isDemo: boolean; seen: boolean }

const find = (target: string): Element | null => document.querySelector(`[data-tour="${target}"]`);

export function readKey(): string | null {
  try {
    return sessionStorage.getItem(TOUR_KEY);
  } catch {
    return null;
  }
}

/** Belongs on a page that has loaded, because it looks at the tab and at the parts of the page once, when it appears. */
export function Tour({ owner, isDemo, seen }: Props) {
  const api = useApi();
  const [isOn, setOn] = useState(() => startsTour({ key: readKey(), owner, isDemo, seen }) && !document.querySelector("dialog[open]"));
  if (!isOn) return null;

  const close = (isSeen: boolean) => {
    setOn(false);
    try {
      sessionStorage.setItem(TOUR_KEY, owner);
    } catch { /* then it comes again with the next page */ }
    // Not saved: then it is shown once more another day.
    if (isSeen && !isDemo) void api.seeTour().catch(() => {});
  };
  return <Steps canForget={!isDemo && !seen} onClose={close} />;
}

/** Room between the bright part and what is around it, and to the edges of the window. */
const GAP = 6;
const EDGE = 12;
const POINTER = 14;

interface Place { hole: { top: number; left: number; width: number; height: number } | null; top: number; pointer: { side: "top" | "bottom"; left: number } | null }

/** With what reaches over its edge, such as the round button of "Call Maaya". */
function around(part: Element): DOMRect {
  const all = [part, ...part.children].map((element) => element.getBoundingClientRect()).filter(({ width }) => width > 0);
  if (all.length === 0) return new DOMRect();
  const [left, top] = [Math.min(...all.map((rect) => rect.left)), Math.min(...all.map((rect) => rect.top))];
  return new DOMRect(left, top, Math.max(...all.map((rect) => rect.right)) - left, Math.max(...all.map((rect) => rect.bottom)) - top);
}

/**
 * Brings the part to the top, so that the box has room under it. The last card of a page can only get there when the page
 * is longer, so it is made longer for this step. The bar at the bottom only comes into view, which it is on most phones.
 */
function bringUp(part: Element | null): void {
  const { body, documentElement: page } = document;
  body.style.paddingBottom = "";
  if (!part) return;
  if (part.closest("nav")) {
    const hidden = part.getBoundingClientRect().bottom + EDGE - window.innerHeight;
    if (hidden > EDGE) window.scrollBy({ top: hidden, behavior: "instant" });
    return;
  }
  const wanted = window.scrollY + part.getBoundingClientRect().top - 3 * EDGE;
  const missing = Math.ceil(wanted - (page.scrollHeight - window.innerHeight));
  if (missing > 0) body.style.paddingBottom = `${missing}px`;
  window.scrollTo({ top: wanted, behavior: "instant" });
}

/** The box goes under the bright part, else above it, and only without room for either onto it. */
function placeBox(part: Element | null, box: HTMLElement): Place {
  const { innerHeight: height, innerWidth: width } = window;
  const rect = part && around(part);
  if (!rect || rect.width === 0) return { hole: null, top: Math.max(EDGE, (height - box.offsetHeight) / 2), pointer: null };
  const hole = { top: rect.top - GAP, left: rect.left - GAP, width: rect.width + 2 * GAP, height: rect.height + 2 * GAP };
  const side = box.getBoundingClientRect();
  const left = Math.min(Math.max(rect.left + rect.width / 2, side.left + 28), Math.min(side.right, width) - 28) - side.left;
  const under = hole.top + hole.height + POINTER;
  if (under + box.offsetHeight + EDGE <= height) return { hole, top: under, pointer: { side: "top", left } };
  const above = hole.top - POINTER - box.offsetHeight;
  if (above >= EDGE) return { hole, top: above, pointer: { side: "bottom", left } };
  return { hole, top: Math.max(EDGE, height - box.offsetHeight - EDGE), pointer: null };
}

function Steps({ canForget, onClose }: { canForget: boolean; onClose: (isSeen: boolean) => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [at, setAt] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const step = steps[at];
  const isLast = at === steps.length - 1;

  const start = useEffectEvent(() => {
    const found = stepsOn((target) => find(target) !== null);
    if (found.length === 0) return onClose(false);
    setSteps(found);
    dialog.current?.showModal();
  });
  useEffect(() => {
    const element = dialog.current;
    // As a task of its own: the parts of the page appear together with this.
    const first = setTimeout(() => start(), 0);
    return () => {
      clearTimeout(first);
      element?.close();
    };
  }, []);

  const target = step?.target;
  useEffect(() => {
    if (!target) return;
    const measure = () => {
      if (box.current) setPlace(placeBox(find(target), box.current));
    };
    const show = () => {
      bringUp(find(target));
      measure();
    };
    show();
    // A refresh of the page or a turned phone moves everything.
    const watch = new ResizeObserver(measure);
    watch.observe(document.body);
    if (box.current) watch.observe(box.current);
    window.addEventListener("resize", show);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", show);
      window.removeEventListener("scroll", measure);
      document.body.style.paddingBottom = "";
    };
  }, [target]);

  const next = () => (isLast ? onClose(true) : setAt(at + 1));
  const { hole, pointer } = place ?? {};
  return (
    <dialog
      ref={dialog}
      className={styles.tour}
      aria-label="A short tour"
      aria-describedby={`${id}-text`}
      onCancel={(event) => {
        event.preventDefault();
        onClose(false);
      }}
      // The browser closed it without asking, for example by the back gesture on Android.
      onClose={() => {
        if (!dialog.current?.open) onClose(false);
      }}
    >
      {/* Over the bright part, so that a tap there goes on and does nothing else. The button "Next" does the same. */}
      {hole ? <div className={styles.hole} style={hole} onClick={next} data-testid="tour-hole" /> : <div className={styles.dark} />}
      <div
        ref={box}
        className={styles.box}
        data-ready={place !== null}
        data-pointer={pointer?.side}
        style={{ top: place?.top ?? 0, "--pointer": `${pointer?.left ?? 0}px` } as CSSProperties}
      >
        <div id={`${id}-text`} role="status">
          <p className={styles.count}>{at + 1} of {steps.length}</p>
          <p className={styles.text}>{step?.text}</p>
        </div>
        <div className={styles.buttons}>
          <Button onClick={next}>{isLast ? "Done" : "Next"}</Button>
          {!isLast && <Button tone="quiet" onClick={() => onClose(false)}>Skip</Button>}
          {canForget && !isLast && <Button tone="quiet" onClick={() => onClose(true)}>Don’t show again</Button>}
        </div>
      </div>
    </dialog>
  );
}
