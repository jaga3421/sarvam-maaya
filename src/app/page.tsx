import { Mover } from "@/components/landing/Mover";

// Three weeks of a habit fading out: 1 is a full day, 0 is a day that never happened.
const DAYS = [1, 0.92, 1, 0.84, 0.9, 0.7, 0.78, 0.6, 0, 0.52, 0.4, 0, 0.3, 0, 0.2, 0, 0, 0.12, 0, 0, 0];

/* Plain links on purpose: the sign-in page has a policy of its own, which only comes with a full load. */
/* oxlint-disable next/no-html-link-for-pages */
export default function Page() {
  return (
    <main>
      <Mover />

      <section className="fold fold-one" data-fold>
        <p className="wordmark" aria-hidden="true">
          {"MAAYA".split("").map((letter, i) => (
            <span key={i} style={{ "--i": i } as React.CSSProperties}>{letter}</span>
          ))}
        </p>
        <div className="copy">
          <h1>Showing up is easier when someone notices.</h1>
          <p>Maaya is a workout coach for people who are just getting started.</p>
          <nav className="enter" aria-label="Get started">
            <a href="/login">Log in or sign up</a>
            <a href="/login?guest">Continue as guest</a>
          </nav>
        </div>
      </section>

      <section className="fold fold-two" data-fold>
        <div className="copy">
          <h2>
            Nobody <span className="shrink">quits</span> out loud.
          </h2>
          <p>You miss a Tuesday. Then a week. Then it’s something you used to do, and nobody said a word.</p>
          <div className="days" role="img" aria-label="Three weeks of workouts, fading from every day to none">
            {DAYS.map((level, i) => (
              <i key={i} style={{ "--level": level, "--i": i } as React.CSSProperties} />
            ))}
          </div>
        </div>
      </section>

      <section className="fold fold-three" data-fold>
        <div className="copy">
          <h2>Maaya notices.</h2>
          <p>A coach that starts where you are, works with whatever you’ve got, and is still there on the day you almost didn’t.</p>
          <button type="button" className="move" data-next-move>
            Show me a move
          </button>
        </div>
        <footer>
          <span>Maaya</span>
          <a href="/login">Get started</a>
        </footer>
      </section>
    </main>
  );
}
