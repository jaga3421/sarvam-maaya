import type { ConversationAgent } from "@sarvam/voice-agents-sdk/browser";
import { LIMITS } from "@/domain/limits";
import { quietConsole } from "./quiet-console";
import type { CallEngine, EngineEvents } from "./types";

export type StartProblem = "mic" | "limit" | "auth" | "network" | "timeout";

/** Why a live call did not start. The SDK's own message is left out, because it can hold the address. */
export class VoiceStartError extends Error {
  override name = "VoiceStartError";
  constructor(readonly reason: StartProblem) {
    super(reason);
  }
}

const STOP_WAIT_MS = 2_000;
/** From the open line to the first word. A coach who stays silent is no call, and the script can still take over. [TUNE] */
const FIRST_WORD_MS = 12_000;
const REFRESH_AGAIN_MS = 1_500;
const LONGEST_GOODBYE_MS = 10_000;
// Speech rarely has a mean level above a quarter of the largest possible one.
const LEVEL_GAIN = 4;

/** A phone's loudspeaker is quiet at the normal volume. The package itself advises 1.5 to 2 there. [TUNE] */
const PHONE_GAIN = 1.5;

/** An iPad calls itself a Mac, but has a touch screen. */
const isPhone = (): boolean => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** The voice package is large, so it is loaded while the phone rings. Tried again at the start of the call when that failed. */
export const loadVoicePackage = () => import("@sarvam/voice-agents-sdk/browser");

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function problemOf(error: unknown): StartProblem {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  if (status === 429) return "limit";
  return status === 401 || status === 403 ? "auth" : "network";
}

/**
 * A live call with a Sarvam agent. One engine makes one call. The caller asks for the microphone first, and keeps
 * that stream until `connected`, which comes with the first sign of the coach. `lab` uses the test exception of the link route.
 */
export function voiceAgentEngine({ lab = false }: { lab?: boolean } = {}): CallEngine {
  let agent: ConversationAgent | null = null;
  let muted = false;
  let hangUp: (() => Promise<void>) | null = null;
  let isStopped = false;

  return {
    kind: "voice_agent",

    async start(ticket, on, signal) {
      if (ticket.engine !== "voice_agent") throw new Error("This ticket is for another engine");
      if (hangUp) throw new Error("This engine has already been started");
      if (isStopped || signal.aborted) {
        hangUp = async () => {};
        return on.ended({ by: "user" });
      }
      const { greeting } = ticket.agent;
      const restoreConsole = quietConsole();
      let phase: "starting" | "live" | "over" = "starting";
      let playingUntil = 0;
      let isLeaving = false;
      // A function, because TypeScript does not see that callbacks change the phase.
      const isOver = () => phase === "over";
      let resolveStart = () => {};
      let rejectStart: (problem: VoiceStartError) => void = () => {};
      const started = new Promise<void>((resolve, reject) => {
        resolveStart = resolve;
        rejectStart = reject;
      });

      /** The SDK keeps the microphone open after the coach hangs up or the line drops, so this always runs. */
      const release = async () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        await Promise.race([Promise.resolve(agent?.stop()).catch(() => {}), wait(STOP_WAIT_MS)]);
        restoreConsole();
      };
      const fail = (reason: StartProblem) => {
        if (phase !== "starting") return;
        phase = "over";
        void release();
        rejectStart(new VoiceStartError(reason));
      };
      const end = (...[how]: Parameters<EngineEvents["ended"]>): Promise<void> => {
        if (isOver()) return Promise.resolve();
        phase = "over";
        const released = release();
        resolveStart();
        on.ended(how);
        return released;
      };
      /** Before the call is connected, any ending is a failed start. */
      const lose = (by: "network" | "error", reason?: string) => {
        if (phase === "starting") fail("network");
        else void end({ by, reason });
      };
      const coachLeaves = async () => {
        if (phase === "starting") return fail("network");
        if (isLeaving) return;
        isLeaving = true;
        // The goodbye can still be playing when the line closes.
        await wait(Math.min(Math.max(0, playingUntil - Date.now()), LONGEST_GOODBYE_MS));
        await end({ by: "coach" });
      };
      let timer = setTimeout(() => fail("timeout"), LIMITS.connectSeconds * 1000);
      let isLineOpen = false;
      /** The coach speaks, so this is a call. */
      const hear = ({ isGreeting = false } = {}) => {
        if (phase !== "starting" || !isLineOpen) return;
        phase = "live";
        clearTimeout(timer);
        on.connected(agent?.getInteractionId());
        // The service sends the words of every sentence but this one.
        if (isGreeting && greeting) on.line({ who: "coach", text: greeting });
        resolveStart();
      };
      hangUp = () => end({ by: "user" });
      const onAbort = () => void hangUp?.();
      signal.addEventListener("abort", onAbort);
      on.state("connecting");

      const run = async () => {
        const sdk = await loadVoicePackage();
        if (isOver()) return;

        const audio = new sdk.BrowserAudioInterface(16000, { outputGain: isPhone() ? PHONE_GAIN : 1 });
        const [startAudio, playAudio, interrupt] = [audio.start.bind(audio), audio.output.bind(audio), audio.interrupt.bind(audio)];
        // The SDK reports a refused microphone to nobody, so it is caught here.
        audio.start = async (onSound) => {
          if (isOver()) return;
          try {
            await startAudio(onSound);
          } catch {
            if (phase === "starting") fail("mic");
            else void end({ by: "error", reason: "mic" });
          }
          if (isOver()) await audio.stop();
        };
        audio.output = async (sound, rate = 16000) => {
          hear({ isGreeting: true });
          playingUntil = Math.max(playingUntil, Date.now()) + (sound.length / 2 / rate) * 1000;
          await playAudio(sound, rate);
        };
        audio.interrupt = () => {
          playingUntil = 0;
          interrupt();
        };

        const { slot, version, userIdentifier, languageName, variables, callToken } = ticket.agent;
        const current = new sdk.ConversationAgent({
          apiKey: "",
          baseUrl: "/api/voice-link/",
          customHeaders: lab ? { "X-Lab": "1" } : undefined,
          audioInterface: audio,
          config: {
            // Our server puts in the real IDs.
            org_id: "x", workspace_id: "x", app_id: slot, version,
            user_identifier_type: "custom", user_identifier: userIdentifier,
            interaction_type: sdk.InteractionType.CALL, input_sample_rate: 16000, output_sample_rate: 16000,
            agent_variables: { ...variables, call_token: callToken },
            initial_language_name: languageName as never, // the package does not export this enum
            initial_bot_message: greeting,
          },
          stateCallback: (state) => {
            if (isOver()) return;
            if (state === sdk.AgentState.CONNECTED && !isLineOpen) {
              isLineOpen = true;
              clearTimeout(timer);
              timer = setTimeout(() => fail("timeout"), FIRST_WORD_MS);
              if (muted) current.mute();
            } else if (state === sdk.AgentState.LISTENING) on.state("listening");
            else if (state === sdk.AgentState.SPEAKING) on.state("speaking");
          },
          transcriptCallback: async ({ role, content }) => {
            if (isOver() || !content) return;
            const who = String(role) === "user" ? "you" : "coach";
            if (who === "coach") hear();
            on.line({ who, text: content });
          },
          eventCallback: async ({ type }) => {
            if (isOver() || !String(type).includes("tool_call")) return;
            on.changed();
            setTimeout(() => on.changed(), REFRESH_AGAIN_MS);
          },
          // Not called when the line drops, and sometimes called twice.
          endCallback: async () => void coachLeaves(),
          telemetryCallback: ({ name, properties }) => {
            if (name === "ws_error") return fail("network");
            if (name !== "session_ended") return;
            const { initiatedBy, reason } = properties as { initiatedBy?: string; reason?: string };
            if (initiatedBy === "agent") void coachLeaves();
            else lose(initiatedBy === "error" ? "error" : "network", reason);
          },
          audioLevelCallback: ({ rms }) => {
            if (!isOver()) on.level(Math.min(1, rms * LEVEL_GAIN));
          },
        });
        agent = current;
        await current.start();
        // The link can arrive after we gave up, and the SDK then opens the line anyway.
        if (isOver()) await current.stop();
      };
      run().catch((error: unknown) => fail(problemOf(error)));
      return started;
    },

    setMuted(value) {
      muted = value;
      if (value) agent?.mute();
      else agent?.unmute();
    },

    async stop() {
      isStopped = true;
      await hangUp?.();
    },
  };
}
