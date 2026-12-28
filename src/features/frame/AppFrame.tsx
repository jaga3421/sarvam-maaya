import Link from "next/link";
import type { ReactNode } from "react";

export type Here = "home" | "plan" | "form-check" | "settings";
interface Props { here: Here; name: string; isDemo: boolean; hasAccount: boolean; children: ReactNode }

const PLACES: { here: Here; label: string }[] = [
  { here: "home", label: "Home" }, { here: "plan", label: "Plan" }, { here: "form-check", label: "Form check" }, { here: "settings", label: "Settings" },
];

/** Around every page of a person who is set up. The page brings its own <main>. Plain until it gets its look. */
export function AppFrame({ here, name, children }: Props) {
  return (
    <>
      <header>{name}</header>
      {children}
      <nav aria-label="Pages">
        {PLACES.map((place) => (
          <Link key={place.here} href={`/app/${place.here}`} aria-current={place.here === here ? "page" : undefined}>{place.label}</Link>
        ))}
      </nav>
    </>
  );
}
