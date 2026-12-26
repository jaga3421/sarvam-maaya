import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFor } from "@/features/api";
import { PhotoSwitch } from "@/features/documents/PhotoSwitch";
import { onPermission, savePermission } from "@/features/documents/permission";

// The switch without a browser. These stand-ins for the hooks run its effects once, which is all it needs.
const page = vi.hoisted(() => ({ cells: [] as unknown[], at: 0, effects: [] as (() => void | (() => void))[] }));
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
      return [cells[index], (next: unknown) => void (cells[index] = next)];
    },
    useRef: (first: unknown) => {
      const { cells, index } = cell({ current: first });
      return cells[index];
    },
    useEffect: (run: () => void) => void page.effects.push(run),
  };
});

const api = apiFor("me");
vi.mock("@/features/useApi", () => ({ useApi: () => api }));

interface Shown { props: { children?: Shown[]; checked?: boolean; onChange?: (granted: boolean) => void } }
function mount() {
  const cells: unknown[] = [];
  const draw = () => {
    Object.assign(page, { cells, at: 0, effects: [] });
    return PhotoSwitch() as unknown as Shown;
  };
  draw();
  const ends = page.effects.map((run) => run());
  return {
    isOn: () => draw().props.children![0]!.props.checked,
    tap: (granted: boolean) => draw().props.children![0]!.props.onChange!(granted),
    saysStopped: () => !!draw().props.children![1],
    end: () => ends.forEach((end) => end?.()),
  };
}

let isGiven: boolean;
let saveMs: number;
beforeEach(() => {
  vi.useFakeTimers();
  [isGiven, saveMs] = [true, 2_500];
  const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  vi.spyOn(api, "getProfile").mockImplementation(async () => {
    const consents = { documents: { granted: isGiven } };
    await after(200);
    return { consents } as never;
  });
  vi.spyOn(api, "setConsent").mockImplementation(async ({ granted }) => {
    await after(saveMs);
    isGiven = granted;
    return {} as never;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("a switch that comes back while off is being saved shows off, and ends on what is saved", async () => {
  const first = mount();
  await vi.advanceTimersByTimeAsync(300);
  expect(first.isOn()).toBe(true);
  first.tap(false);
  await vi.advanceTimersByTimeAsync(500);
  first.end();
  const again = mount();
  expect(again.isOn()).toBe(false);
  await vi.advanceTimersByTimeAsync(10_000);
  expect([again.isOn(), isGiven]).toEqual([false, false]);
  again.end();
});

it("the words about a stopped page go when the consent is given again beside the switch", async () => {
  const endPart = onPermission(api, (granted) => !granted);   // a part with a page on its way
  const shown = mount();
  await vi.advanceTimersByTimeAsync(300);
  shown.tap(false);
  expect(shown.saysStopped()).toBe(true);
  await vi.advanceTimersByTimeAsync(3_000);
  void savePermission(api, true);
  await vi.advanceTimersByTimeAsync(3_000);
  expect([shown.isOn(), shown.saysStopped()]).toEqual([true, false]);
  shown.end();
  endPart();
});
