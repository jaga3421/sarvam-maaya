import styles from "./login.module.css";

const POINTS = [
  { title: "Plan your workout", text: "A week that fits your days and what you have at home.", icon: "M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4" },
  { title: "Talk it through before and after", text: "Maaya calls you, and you can talk to her any time.", icon: "M20 11.5a7.5 7 0 0 1-11 6.2L4.5 19l1.2-3.9A7 7 0 1 1 20 11.5z" },
  { title: "Log your sets by voice", text: "Just say them. Check them, and they are saved.", icon: "M12 4a2.8 2.8 0 0 1 2.8 2.8v4.4a2.8 2.8 0 0 1-5.6 0V6.8A2.8 2.8 0 0 1 12 4zM6 11.5a6 6 0 0 0 12 0M12 17.5V20" },
  { title: "Stay consistent, day after day", text: "She notices a missed day, and helps you start again.", icon: "M12 3.5c.5 3.5 5.5 5.5 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2 1-3.5 2.3-4.7.3 1.4 1 2.2 1.9 2.7-.4-3.3.1-6.3 1.3-8.5z" },
];

/** What Maaya does. The longer texts are only there on a wide screen. */
export function Pitch() {
  return (
    <>
      <h1>Your workout coach who calls you</h1>
      <ul className={styles.points}>
        {POINTS.map(({ title, text, icon }) => (
          <li key={title}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
            <div>
              <strong>{title}</strong>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
