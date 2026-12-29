import type { Line } from "@/contracts/calls";
import type { Choice, Effect, Step } from "@/contracts/script";
import type { CallOutcome } from "@/domain/types";
import type { ClipPlayer } from "../clip-player";
import type { CallEngine, EngineEvents } from "./types";

const AUDIO_WAIT_MS = 4_000;
/** Nobody waits longer than this for an idea. */
const IDEAS_WAIT_MS = 2_500;
const LEVEL_EVERY_MS = 80;
const readingTime = (text: string): number => Math.max(2_000, 60 * text.length);

/** The button that is there during the whole call, whatever the script asks. */
export const HURTS: Choice = { label: "Something hurts", effect: { kind: "pain" }, next: null };

export interface ScriptHost {
  /** Gets the sound of a line. Null when there is none. */
  load(line: Line): Promise<AudioBuffer | null>;
  player: Pick<ClipPlayer, "play" | "stop" | "level"> | null;
  /** The steps with ideas that were not ready yet when the call began. */
  later?(): Promise<Step[]>;
  /** The step that is on now. */
  show(step: Step): void;
  /** Does what a choice asks for and says what came of it. Null when nothing was saved: the choices stay open. */
  act(effect: Effect): Promise<Partial<CallOutcome> | null>;
}

export interface ScriptedEngine extends CallEngine {
  /** A tap. Late and double taps are ignored. */
  choose(choice: Choice): Promise<void>;
}

/** Plays a script: the coach speaks and the person taps. It needs no microphone, and without sound it shows the words. */
export function scriptedEngine(host: ScriptHost): ScriptedEngine {
  let on: EngineEvents | null = null;
  let steps: Step[] = [];
  let step: Step | null = null;
  const clips = new Map<string, Promise<AudioBuffer | null>>();
  let outcome: CallOutcome = { source: "taps" };
  let isOver = false;
  let isActing = false;
  // Ideas that are on their way, and the step that waits for them.
  let ideas: Promise<unknown> | null = null;
  let waitsFor: string | null = null;
  // Cutting a turn short stops the sound and every wait that belongs to it.
  let cut = () => {};

  const end = (by: "user" | "coach") => {
    if (isOver) return;
    isOver = true;
    cut();
    on?.ended({ by, outcome });
  };

  /** Two at a time, in the order of the script. */
  const loadAll = (lines: Line[]) => {
    const lanes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];
    lines.forEach((line, index) => {
      const lane = index % lanes.length;
      const clip = lanes[lane]!.then(() => (isOver ? null : host.load(line))).catch(() => null);
      clips.set(line.sig, clip);
      lanes[lane] = clip;
    });
  };

  const askLater = (later: () => Promise<Step[]>) => {
    ideas = later().then((fresh) => {
      if (isOver) return;
      steps = steps.map((old) => (old === step ? old : fresh.find(({ id }) => id === old.id) ?? old));
      if (host.player) loadAll(fresh.flatMap((item) => item.say).filter(({ sig }) => !clips.has(sig)));
    }).catch(() => {}).finally(() => (ideas = null));
  };

  const go = (id: string | null | undefined): void => {
    if (isOver) return;
    const next = steps.find((item) => item.id === id);
    if (!next) return end("coach");
    if (next.hasIdeas && ideas && waitsFor !== next.id) {
      waitsFor = next.id;
      const goOn = () => {
        // Something that hurts goes first, and then nobody waits any more.
        if (waitsFor !== next.id || isOver) return;
        clearTimeout(timer);
        ideas = null;
        go(next.id);
      };
      const timer = setTimeout(goOn, IDEAS_WAIT_MS);
      void ideas.then(goOn);
      return;
    }
    waitsFor = null;
    step = next;
    host.show(next);
    void speak(next);
  };

  const speak = async (current: Step) => {
    cut();
    let isCut = false;
    let release = () => {};
    const whenCut = new Promise<null>((resolve) => (release = () => resolve(null)));
    const timers: ReturnType<typeof setTimeout>[] = [];
    cut = () => {
      isCut = true;
      timers.forEach(clearTimeout);
      release();
      host.player?.stop();
    };
    const wait = (ms: number) => Promise.race([whenCut, new Promise<null>((resolve) => timers.push(setTimeout(() => resolve(null), ms)))]);

    for (const line of current.say) {
      on?.state("speaking");
      on?.line({ who: "coach", text: line.display });
      const clip = await Promise.race([clips.get(line.sig) ?? null, wait(AUDIO_WAIT_MS)]);
      if (isCut) return;
      const heard = clip !== null && (await play(clip));
      if (isCut) return;
      if (!heard) await wait(readingTime(line.display));
      if (isCut) return;
    }
    on?.state("listening");
    if (current.choices.length === 0) go(current.next);
  };

  const play = async (clip: AudioBuffer): Promise<boolean> => {
    const { player } = host;
    if (!player) return false;
    const meter = setInterval(() => on?.level(player.level()), LEVEL_EVERY_MS);
    try {
      await player.play(clip);
      return true;
    } catch {
      return false;
    } finally {
      clearInterval(meter);
      on?.level(0);
    }
  };

  return {
    kind: "scripted",

    async start(ticket, events, signal) {
      if (ticket.engine !== "scripted") throw new Error("This ticket is for another engine");
      if (on) throw new Error("This engine has already been started");
      on = events;
      if (isOver || signal.aborted) {
        isOver = true;
        return on.ended({ by: "user" });
      }
      signal.addEventListener("abort", () => end("user"), { once: true });
      steps = ticket.script.steps;
      if (host.player) loadAll(steps.flatMap((item) => item.say));
      if (host.later) askLater(host.later);
      on.connected();
      go(ticket.script.start);
    },

    async choose(choice) {
      const from = step;
      const paused = waitsFor;
      if (isOver || isActing || (paused && choice !== HURTS) || !from || (choice !== HURTS && !from.choices.includes(choice))) return;
      isActing = true;
      waitsFor = null;
      cut();
      if (choice !== HURTS) on?.line({ who: "you", text: choice.label });
      on?.state("listening");
      const result = choice.effect ? await host.act(choice.effect).catch(() => null) : {};
      isActing = false;
      if (result) outcome = { ...outcome, ...result };
      if (isOver) return;
      if (result) go(choice.next);
      else if (paused) go(paused);
      // Nothing was saved. A step without a question would now wait for ever, so it goes on.
      else if (from.choices.length === 0) go(from.next);
    },

    // The microphone is not used, so there is nothing to mute.
    setMuted() {},

    async stop() {
      end("user");
    },
  };
}
