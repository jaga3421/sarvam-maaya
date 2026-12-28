// What the tour of home shows, and when it starts by itself.

export interface Step { /** The part of the page with this data-tour. */ target: string; text: string }

const STEPS: Step[] = [
  { target: "today", text: "This is your workout for today. Maaya can call you before it." },
  { target: "talk-now", text: "Tap it, and Maaya calls you right away." },
  { target: "workout-done", text: "When you are done, tap here and just say your sets." },
  { target: "streak", text: "Your workouts in a row. Tap a day to see what you did." },
  { target: "plan", text: "What you do today and tomorrow." },
  { target: "call-maaya", text: "Ask or tell Maaya anything, any time." },
];

/** Without the parts that are not on the page, such as "Talk now" on a rest day. */
export const stepsOn = (isThere: (target: string) => boolean): Step[] => STEPS.filter(({ target }) => isThere(target));

/**
 * Of this tab: "1" asks for the tour, and the ID of a person says that this person has closed it here. "off" keeps it
 * away, for tests.
 */
export const TOUR_KEY = "maaya.tour";

/** A demo person sees it each time somebody chooses one, which sets "1". Everybody else sees it until they have seen it. */
export const startsTour = ({ key, owner, isDemo, seen }: { key: string | null; owner: string; isDemo: boolean; seen: boolean }): boolean =>
  key !== "off" && (key === "1" || (!isDemo && !seen && key !== owner));
