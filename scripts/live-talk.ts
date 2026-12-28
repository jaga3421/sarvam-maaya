import type { Page } from "@playwright/test";
import type { CallCard, CallStatus, HomeView, LiveView, WorkoutView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import type { LanguageChoice } from "@/domain/types";

// One live call in a real browser, where invented sentences take the place of a microphone. See live-calls.ts.

export interface Sentence { text: string; /** Its sound, in base64. */ sound: string }
export interface Talk { language: LanguageChoice; sentences: Sentence[]; expects: "one hour later" | "knee" }
export interface Line { /** Seconds since the call began. */ at: number; who: "coach" | "test"; text: string }
export interface TalkResult {
  /** Why no live call came about. Then no minutes were used, or hardly any. */
  notLive?: string;
  lines: Line[]; passed: boolean;
  /** Seconds from the end of the last sentence until the app had it. */
  savedAfter: number | null;
}

/** Every microphone the page opens is a silent one that plays our sentences. Runs before any script of the page. */
function installMicrophone(): void {
  const open: MediaStreamAudioDestinationNode[] = [];
  let context: AudioContext | undefined;
  navigator.mediaDevices.getUserMedia = async () => {
    context ??= new AudioContext();
    const microphone = context.createMediaStreamDestination();
    open.push(microphone);
    return microphone.stream;
  };
  Object.assign(window, { sayForTest: async (sound: string) => {
    if (!context) throw new Error("The page has not opened a microphone");
    const bytes = Uint8Array.from(atob(sound), (letter) => letter.charCodeAt(0));
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(bytes.buffer);
    for (const microphone of open) if (microphone.stream.active) source.connect(microphone);
    await new Promise((resolve) => {
      source.onended = resolve;
      source.start();
    });
  } });
}

const CONNECT_MS = 30_000;
const ANSWER_MS = 20_000;
const SAVE_MS = 25_000;
const HOUR_MS = 3_600_000;
/** How long a coach needs for a letter. The page does not say when the sound is over. */
const LETTER_MS = 65;
const dayOf = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Uses a new sample person, so the limit of one person is never in the way. Always hangs up. `pace` shortens the waiting in tests. */
export async function talk(page: Page, origin: string, inviteCode: string, { language, sentences, expects }: Talk, pace = 1): Promise<TalkResult> {
  const lines: Line[] = [];
  const nothing = (notLive: string): TalkResult => ({ notLive, lines, passed: false, savedAfter: null });
  const api = page.context().request;
  const send = async (method: "POST" | "PUT", path: string, data: unknown) => {
    const response = await api.fetch(`${origin}/api/v1${path}`, { method, data, headers: { origin } });
    if (!response.ok()) throw new Error(`${path} answered ${response.status()}`);
    return response.text().then((text): unknown => (text ? JSON.parse(text) : null));
  };
  const read = async <T>(path: string): Promise<T> => {
    const response = await api.get(`${origin}/api/v1${path}`);
    if (!response.ok()) throw new Error(`${path.split("/")[1]} answered ${response.status()}`);
    return await response.json() as T;
  };

  if (inviteCode) await send("POST", "/invite", { code: inviteCode });
  // Online the browser gets its session from the page, so the demo is chosen there, as a visitor does.
  await page.goto(`${origin}/login?demo`);
  await page.getByRole("button", { name: /Asha/ }).click();
  await page.waitForURL("**/app/home", { timeout: CONNECT_MS });
  const { profile } = await read<ProfileView>("/profile");
  await send("PUT", "/profile", { ...profile, language, injuries: profile!.injuries.map(({ area, since, cleared, source, exerciseId }) => ({ area, since, cleared, source, ...(exerciseId && { exerciseId }) })) });
  await send("POST", "/consents", { kind: "calls", granted: true });

  const before = (await read<HomeView>("/home")).next;
  if (!before) return nothing("The sample person has no workout");
  const wanted = Date.parse(before.startAt) + HOUR_MS;
  if (dayOf(wanted) !== dayOf(Date.parse(before.startAt))) return nothing("An hour later is another day already. Try again earlier in the day");
  const { call } = await send("POST", "/calls", { kind: "pre_workout", delaySeconds: 0 }) as { call: CallCard };

  await page.addInitScript(installMicrophone);
  await page.goto(`${origin}/app/live?call=${call.id}`);
  const answer = page.getByRole("button", { name: "Answer", exact: true });
  await answer.waitFor({ timeout: ANSWER_MS });
  // The page says this only when a live call is possible now. Without it, nothing is spent.
  if (!(await page.getByText("Uses your microphone.").isVisible())) return nothing("This call would not be live. /app/lab/voice names what is missing");

  await answer.click();
  const mute = page.getByRole("button", { name: "Mute", exact: true });
  try {
    await mute.waitFor({ timeout: CONNECT_MS });
  } catch {
    return nothing("The scripted call took over, because the voice service did not answer");
  }

  const startedAt = Date.now();
  const now = () => Math.round((Date.now() - startedAt) / 100) / 10;
  let heardAt = Date.now();
  const listen = async () => {
    const text = (await page.getByRole("log").locator("p").last().textContent({ timeout: 1_000 }).catch(() => ""))?.trim();
    const last = lines.findLast(({ who }) => who === "coach");
    if (!text || text === last?.text) return;
    heardAt = Date.now();
    // A line that is still growing stays one line.
    if (last && lines.at(-1) === last && text.startsWith(last.text)) last.text = text;
    else lines.push({ at: now(), who: "coach", text });
  };
  const until = async (isDone: () => boolean | Promise<boolean>, ms: number): Promise<boolean> => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      await listen();
      if (await isDone()) return true;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return false;
  };
  const isLive = () => mute.isVisible();
  /** The coach has said something after our last sentence, and has had the time to finish it. */
  const isOurTurn = () => {
    const last = lines.at(-1);
    return last?.who === "coach" && Date.now() - heardAt > (1_000 + last.text.length * LETTER_MS) * pace;
  };
  const isSaved = async (): Promise<boolean> => {
    if (expects === "knee") {
      const { profile: saved } = await read<ProfileView>("/profile");
      const isKnown = !!saved?.injuries.some(({ area, cleared, source }) => area === "knee" && !cleared && source === "call");
      return isKnown && (await read<WorkoutView>(`/workouts/${before.id}`)).leftOut.some(({ why }) => /knee/.test(why));
    }
    return Date.parse((await read<CallStatus>(`/calls/${call.id}`)).workout.startAt) === wanted;
  };

  let savedAfter: number | null = null;
  let passed = false;
  try {
    for (const { text, sound } of sentences) {
      // Goes on after a while, as a person would.
      await until(async () => isOurTurn() || !(await isLive()), ANSWER_MS);
      if (!(await isLive())) break;
      lines.push({ at: now(), who: "test", text });
      await page.evaluate((sound) => (window as unknown as { sayForTest(sound: string): Promise<void> }).sayForTest(sound), sound);
    }
    const saidAt = Date.now();
    // Saved may also come just after the coach has hung up.
    passed = await until(isSaved, SAVE_MS);
    if (passed) savedAfter = Math.round((Date.now() - saidAt) / 100) / 10;
    await until(isOurTurn, ANSWER_MS / 2);
  } finally {
    // Every started minute costs.
    await page.getByRole("button", { name: "End call" }).click({ timeout: 2_000 }).catch(() => {});
    const isOver = async () => (await read<LiveView>("/live")).call === null;
    for (let i = 0; i < 20 && !(await isOver().catch(() => false)); i++) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { lines, passed, savedAfter };
}
