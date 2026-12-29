import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import styles from "./onboarding.module.css";

const CARDS: { title: string; text: string; isLater?: true; drawing: ReactNode }[] = [
  { title: "She calls you before", text: "Maaya helps you to be consistent. She calls you, reminds you and gets you ready for your workout.",
    drawing: <path d="M15 8h5l3 8-4 3a22 22 0 0 0 10 10l3-4 8 3v5a4 4 0 0 1-4 4C22 37 11 26 11 12a4 4 0 0 1 4-4ZM31 8a9 9 0 0 1 9 9M31 14a3 3 0 0 1 3 3" /> },
  { title: "She plans and logs", text: "Maaya plans your workout if you do not have a plan. Tell her your sets, and she writes them down.",
    drawing: <path d="M12 10h24v30H12ZM19 6h10v7H19ZM17 21l2 2 4-4M27 21h5M17 31l2 2 4-4M27 31h5" /> },
  { title: "She talks with you after", text: "When you are done, she asks how it went and gets you ready for the next day. You can also take a photo of your workout notes, and she logs them. So you stay consistent.",
    drawing: <path d="M8 10h32v22H24l-9 8v-8H8ZM16 19h16M16 25h9" /> },
  { title: "She helps with your form", text: "Later Maaya can watch your moves through the camera and help you to do them well.", isLater: true,
    drawing: <path d="M6 15h8l3-5h14l3 5h8v24H6ZM24 19a7 7 0 1 0 0 14 7 7 0 0 0 0-14" /> },
];

/** What Maaya does, one card at a time. They can be swiped, and all of them are there for a screen reader. */
export function Cards({ onDone }: { onDone: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const isLast = at === CARDS.length - 1;
  const show = (index: number) => {
    const card = list.current?.children[Math.max(0, Math.min(CARDS.length - 1, index))] as HTMLElement | undefined;
    // How it moves is in the styles, because some people want no movement.
    if (card) list.current!.scrollTo({ left: card.offsetLeft - list.current!.offsetLeft });
  };
  const onKey = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    show(at + by);
  };
  return (
    <>
      <div className={styles.deck} onKeyDown={onKey}>
        <ul ref={list} tabIndex={0} aria-label="What Maaya does" className={styles.cards}
          onScroll={({ currentTarget: { scrollLeft, clientWidth } }) => setAt(Math.round(scrollLeft / Math.max(1, clientWidth)))}>
          {CARDS.map(({ title, text, isLater, drawing }) => (
            <li key={title}>
              <svg viewBox="0 0 48 48" aria-hidden="true">{drawing}</svg>
              <h2>{title}</h2>
              {isLater && <p className={styles.later}>Coming soon</p>}
              <p>{text}</p>
            </li>
          ))}
        </ul>
        <div className={styles.dots} aria-hidden="true">
          {CARDS.map(({ title }, index) => <span key={title} className={index === at ? styles.here : undefined} />)}
        </div>
        <p role="status" className={styles.unseen}>Card {at + 1} of {CARDS.length}</p>
      </div>
      <div className={styles.actions}>
        {!isLast && <Button tone="quiet" onClick={onDone}>Skip</Button>}
        <Button onClick={() => (isLast ? onDone() : show(at + 1))}>
          {isLast ? "Let’s start" : (
            <span className={styles.arrow}>Next <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></span>
          )}
        </Button>
      </div>
    </>
  );
}
