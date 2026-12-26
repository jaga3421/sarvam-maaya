import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFor } from "@/features/api";
import { answerOnItsWay, isPermitted, isTakenBack, lastSaved, onPermission, savePermission } from "@/features/documents/permission";
import { readPage } from "@/features/documents/read";
import { leave } from "@/features/leave";
import { subscribe } from "@/features/push/subscription";
import { currentPerson, setPerson } from "@/features/request";
import { EditPart } from "@/features/settings/EditPart";
import { Settings } from "@/features/settings/Settings";
import { sendSets } from "@/features/workout/send-sets";
import type { Profile } from "@/domain/types";

// An action with more than one request, where somebody else gets the page between two of them. Every step has to name
// the person for whom the action began, because only then can the server refuse it.

const { asha, ravi, page } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "AQID";
  return { asha: "asha", ravi: "ravi", page: { cells: [] as unknown[], at: 0, effects: [] as (() => unknown)[] } };
});
vi.mock("@/features/useApi", async () => {
  const api = (await import("@/features/api")).apiFor("asha");
  return { useApi: () => api };
});
vi.mock("@/features/unsent", () => ({ resumeUnsent: () => {} }));
vi.mock("@/components/ui/Sheet", () => ({ Sheet: () => null, useKeepSheetOpen: () => {} }));
// Stand-ins for the hooks, as in photo-switch.test.ts.
vi.mock("react", async (original) => {
  const cell = (first: unknown) => {
    const { cells } = page;
    const index = page.at++;
    if (!(index in cells)) cells[index] = typeof first === "function" ? first() : first;
    return { cells, index };
  };
  return {
    ...(await original<typeof import("react")>()),
    useState: (first: unknown) => {
      const { cells, index } = cell(first);
      return [cells[index], (next: unknown) => void (cells[index] = typeof next === "function" ? next(cells[index]) : next)];
    },
    useRef: (first: unknown) => {
      const { cells, index } = cell({ current: first });
      return cells[index];
    },
    useCallback: (work: unknown) => work,
    useEffect: (run: () => unknown) => void page.effects.push(run),
  };
});
type Props = Record<string, unknown>;
function mount(draw: () => unknown) {
  const cells: unknown[] = [];
  const shown = () => {
    Object.assign(page, { cells, at: 0, effects: [] });
    return draw();
  };
  const find = (node: unknown, fits: (props: Props) => boolean): Props | undefined => {
    if (Array.isArray(node)) return node.map((one) => find(one, fits)).find(Boolean);
    const props = (node as { props?: Props } | null)?.props;
    if (!props) return undefined;
    return fits(props) ? props : find(props.children, fits);
  };
  shown();
  page.effects.forEach((run) => run());
  return (fits: (props: Props) => boolean) => find(shown(), fits)!;
}

const profile: Profile = {
  displayName: "Asha", timeZone: "Asia/Kolkata", language: { code: "en", mix: false }, experience: "regular", equipment: ["mat"],
  workoutTime: "18:00", callTime: "08:00", restDays: [], weeklyGoal: 5, goals: ["strength"], food: "egg", reminderMinutes: 30, adultConfirmed: true,
  injuries: [{ id: "i1", area: "knee", since: "2026-07-01", cleared: false, source: "log" }], measurements: [{ date: "2026-07-01", heightCm: 165, weightKg: 60 }],
};
let sent: { step: string; owner: string | null }[] = [];
/** The answers wait here when `isHeld`. */
let held: (() => void)[] = [];
let isHeld = false;
let refusedFor: string | null = null;
let clean = () => {};
const REFUSED = () => Response.json({ error: { code: "OTHER_PERSON", message: "Somebody else.", retryable: false } }, { status: 403 });

beforeEach(() => {
  [sent, held, isHeld, refusedFor] = [[], [], false, null];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const owner = new Headers(init.headers).get("x-maaya-owner");
    sent.push({ step: `${init.method} ${path.replace("/api/v1", "")}`, owner });
    const isRefused = owner === refusedFor && init.method !== "GET";
    if (isHeld) await new Promise<void>((resolve) => held.push(resolve));
    if (isRefused) return REFUSED();
    return Response.json({ profile, consents: { documents: { granted: true } }, devices: [], owner: asha, ticket: "t", waitMs: 1, state: "nothing", problem: "empty" });
  });
  clean = setPerson(asha);
});
afterEach(() => clean());

/** Lets the first answer go only when the page belongs to Ravi. After that the server refuses what changes something for Asha. */
async function changeBetween(work: () => unknown): Promise<void> {
  isHeld = true;
  const running = Promise.resolve(work()).catch(() => {});
  await vi.waitFor(() => expect(held.length).toBeGreaterThan(0));
  clean();
  clean = setPerson(ravi);
  expect(currentPerson()).toBe(ravi);
  isHeld = false;
  refusedFor = asha;
  held.forEach((go) => go());
  await running;
}
const allFor = (...steps: string[]) => steps.map((step) => ({ step, owner: asha }));

it("\"It feels fine now\" reads and saves for the same person", async () => {
  const find = mount(() => Settings({ owner: asha, account: null }));
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  await vi.waitFor(() => expect(find((props) => /feels fine/.test(String(props["aria-label"])))).toBeDefined());
  sent = [];
  await changeBetween(find((props) => /feels fine/.test(String(props["aria-label"]))).onClick as () => void);
  await vi.waitFor(() => expect(sent).toEqual(allFor("GET /profile", "PUT /profile")));
});

it("a changed part of the profile is read and saved for the same person", async () => {
  const onSaved = vi.fn();
  const find = mount(() => EditPart({ part: "goals", profile, onSaved }));
  const submit = find((props) => "onSubmit" in props).onSubmit as (event: unknown) => void;
  await changeBetween(() => submit({ preventDefault() {} }));
  await vi.waitFor(() => expect(sent).toEqual(allFor("GET /profile", "PUT /profile")));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(onSaved).not.toHaveBeenCalled();
});

it("answers about photos that wait for each other stay with the person who gave them", async () => {
  const [hers, his] = [apiFor(asha), apiFor(ravi)];
  const told: boolean[] = [];
  const end = onPermission(his, (granted) => void told.push(granted));
  await changeBetween(() => {
    const first = savePermission(hers, false).catch(() => {});
    const second = savePermission(hers, true).catch(() => {});
    expect([isTakenBack(his), answerOnItsWay(his), answerOnItsWay(hers)]).toEqual([false, null, true]);
    return Promise.all([first, second]);
  });
  expect(sent).toEqual(allFor("POST /consents", "POST /consents"));
  expect(told).toEqual([]);
  // What one of them took back or had is not the answer of the other.
  await savePermission(hers, false).catch(() => {});
  expect(await isPermitted(hers)).toBe(true);
  expect([isTakenBack(hers), isTakenBack(his), lastSaved(hers), lastSaved(his)]).toEqual([true, false, true, false]);
  end();
});

it("a slow answer of the person before does not hold up the next one", async () => {
  isHeld = true;
  const slow = savePermission(apiFor(asha), true);
  await vi.waitFor(() => expect(held).toHaveLength(1));
  isHeld = false;
  await savePermission(apiFor(ravi), true);
  expect(sent.map(({ owner }) => owner)).toEqual([asha, ravi]);
  held[0]!();
  await slow;
});

it("a page is sent and its answer fetched for the same person", async () => {
  await changeBetween(() => readPage(apiFor(asha), "plan", new Blob(["x"]), new AbortController().signal));
  expect(sent).toEqual(allFor("POST /documents?kind=plan", "POST /documents/result"));
});
it("sets that are sent one after the other all name the person who did them", async () => {
  const progress = { done: { squat: [{ key: "a", at: 1, reps: 8 }, { key: "b", at: 2, reps: 8 }] }, undone: ["c"] } as never;
  await changeBetween(() => sendSets(apiFor(asha), "w", new Set(["c"]), new Set(), () => progress));
  expect(sent).toEqual(allFor("DELETE /workouts/w/sets/c", "POST /workouts/w/sets", "POST /workouts/w/sets"));
});

/** A browser with a push address. Its server key is the one of the test. */
function withPush() {
  const unsubscribe = vi.fn(async () => true);
  const subscription = { endpoint: "https://push.test/1", unsubscribe, options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer }, toJSON: () => ({ endpoint: "https://push.test/1", keys: {} }) };
  const worker = { getNotifications: async () => [], pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription } };
  vi.stubGlobal("navigator", { userAgent: "Android", serviceWorker: { ready: Promise.resolve(worker), getRegistration: async () => worker } });
  const kept = new Map([["maaya.push.owner", asha]]);
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) });
  return unsubscribe;
}

it("the push address is never saved for the next person, and is given up instead", async () => {
  const unsubscribe = withPush();
  await changeBetween(() => subscribe(asha));
  expect(sent).toEqual(allFor("GET /devices", "POST /devices"));
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it("leaving does not sign out the next person", async () => {
  withPush();
  const assign = vi.fn();
  vi.stubGlobal("window", { location: { assign } });
  await changeBetween(() => leave(apiFor(asha)));
  expect(sent).toEqual(allFor("DELETE /devices", "DELETE /session"));
  expect(assign).not.toHaveBeenCalled();
});

it("only the push setup outside of the pages asks who has the page now", () => {
  const files = readdirSync("src/features", { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name));
  const asks = files.filter((name) => /\bcurrentPerson\(/.test(readFileSync(join("src/features", name), "utf8")));
  expect(asks).toEqual(["push/ServiceWorkerSetup.tsx"]);
});
