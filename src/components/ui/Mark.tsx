import { useId } from "react";
import styles from "./ui.module.css";

const BODY = "M14 47V22l18 17 18-17v25";
// From the outside in: how far each line sits from the figure, and how strong it is.
const ECHOES = [
  [23, 0.09],
  [17, 0.18],
  [11.5, 0.32],
  [6.5, 0.55],
] as const;

/** The figure from the app icon, with the ripples that surround the runner on the intro page. */
export function Mark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="-16 -20 96 96" className={[styles.mark, className].filter(Boolean).join(" ")} aria-hidden="true">
      {ECHOES.map(([distance, strength], i) => (
        <g key={distance} className={styles.echo} style={{ animationDelay: `${(ECHOES.length - i) * 0.22}s` }}>
          {/* Only the line is painted, so whatever is behind the figure shows through. */}
          <mask id={`${id}${i}`} maskUnits="userSpaceOnUse" x="-40" y="-40" width="144" height="144">
            <Outline grow={distance} color="#fff" />
            <Outline grow={distance - 1.5} color="#000" />
          </mask>
          <rect x="-40" y="-40" width="144" height="144" fill="#2b0830" opacity={strength} mask={`url(#${id}${i})`} />
        </g>
      ))}
      <Outline grow={0} color="#2b0830" head="#ee1f6b" />
    </svg>
  );
}

function Outline({ grow, color, head = color }: { grow: number; color: string; head?: string }) {
  return (
    <>
      <path d={BODY} fill="none" stroke={color} strokeWidth={9 + grow * 2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="16" r={6 + grow} fill={head} />
    </>
  );
}
