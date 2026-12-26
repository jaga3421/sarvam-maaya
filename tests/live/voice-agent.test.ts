import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SAMPLE_TICKET } from "@/features/lab/sample-ticket";
import type { CallEngine, EngineEvents } from "@/live/engines/types";
import { voiceAgentEngine } from "@/live/engines/voice-agent";

type Options = {
  apiKey: string; baseUrl: string; customHeaders?: Record<string, string>; config: Record<string, unknown>;
  audioInterface: FakeAudio;
  stateCallback(state: string): void;
  transcriptCallback(message: { role: string; content: string }): Promise<void>;
  eventCallback(event: { type: string }): Promise<void>;
  endCallback(): Promise<void>;
  telemetryCallback(event: { name: string; properties: Record<string, unknown> }): void;
  audioLevelCallback(level: { rms: number }): void;
};

/** What the SDK does with the microphone and the speaker. */
class FakeAudio {
  static micError: Error | null = null;
  static waitForMic: Promise<void> = Promise.resolve();
  isOpen = false;
  outputGain = 0;
  start = async (_onSound: unknown) => {
    await FakeAudio.waitForMic;
    if (FakeAudio.micError) throw FakeAudio.micError;
    this.isOpen = true;
  };
  stop = async () => {
    this.isOpen = false;
  };
  output = async (_sound: Uint8Array, _rate?: number) => {};
  interrupt = () => {};
}

/** Calls back in the same order as SDK 0.0.42 does. */
class FakeAgent {
  static last: FakeAgent;
  static link: () => Promise<void> = async () => {};
  static neverStops = false;
  static made = 0;
  stops = 0;
  isMuted = false;
  isLineOpen = false;
  constructor(readonly options: Options) {
    FakeAgent.last = this;
    FakeAgent.made++;
  }
  async start() {
    this.options.stateCallback("connecting");
    console.log("[SDK] Fetching signed URL from:", "secret-address");
    await FakeAgent.link();
    this.isLineOpen = true;
    // Not awaited, like the SDK, so a refusal is told to nobody.
    void this.options.audioInterface.start(null);
  }
  connect({ isSilent = false } = {}) {
    this.options.stateCallback("connected");
    // The greeting begins at once.
    if (!isSilent) void this.options.audioInterface.output(new Uint8Array(2), 16000);
    this.options.stateCallback("listening");
  }
  close(initiatedBy: string, reason = "connection_lost") {
    this.isLineOpen = false;
    this.options.telemetryCallback({ name: "session_ended", properties: { initiatedBy, reason } });
  }
  async stop() {
    this.stops++;
    if (FakeAgent.neverStops) await new Promise(() => {});
    await this.options.audioInterface.stop();
    this.options.stateCallback("idle");
    await this.options.endCallback();
    if (this.isLineOpen) this.close("user");
  }
  getInteractionId = () => "interaction-1";
  mute = () => void (this.isMuted = true);
  unmute = () => void (this.isMuted = false);
}

vi.mock("@sarvam/voice-agents-sdk/browser", () => ({
  ConversationAgent: class { constructor(options: Options) { return new FakeAgent(options); } },
  BrowserAudioInterface: class { constructor(_rate: number, options: { outputGain: number }) { return Object.assign(new FakeAudio(), options); } },
  AgentState: { CONNECTED: "connected", LISTENING: "listening", SPEAKING: "speaking" },
  InteractionType: { CALL: "call" },
}));

const print = vi.fn();
const realLog = console.log;
const engines: CallEngine[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudio.micError = null;
  FakeAudio.waitForMic = Promise.resolve();
  FakeAgent.link = async () => {};
  FakeAgent.neverStops = false;
  FakeAgent.made = 0;
  print.mockClear();
  console.log = print;
});
afterEach(async () => {
  // A call that is left open keeps the console quiet for the next test.
  for (const engine of engines.splice(0)) void engine.stop();
  await vi.advanceTimersByTimeAsync(2_000);
  console.log = realLog;
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);
const listener = () => ({
  state: vi.fn(), connected: vi.fn(), line: vi.fn(), level: vi.fn(), changed: vi.fn(), ended: vi.fn(),
}) satisfies EngineEvents;

async function begin(options?: { lab?: boolean }) {
  const engine = voiceAgentEngine(options);
  engines.push(engine);
  const on = listener();
  const control = new AbortController();
  const started = engine.start(SAMPLE_TICKET, on, control.signal);
  const outcome = vi.fn();
  started.then(() => outcome("started"), (error: { reason: string }) => outcome(error.reason));
  await settle();
  return { engine, on, outcome, control, agent: FakeAgent.last };
}

async function live() {
  const call = await begin();
  call.agent.connect();
  await settle();
  expect(call.outcome).toHaveBeenCalledWith("started");
  return call;
}

it("connects through our own link route, with no key and the call's facts", async () => {
  const { on, agent } = await live();
  const { options } = agent;
  expect(options.apiKey).toBe("");
  expect(options.baseUrl).toBe("/api/voice-link/");
  expect(options.customHeaders).toBeUndefined();
  expect(options.config).toMatchObject({
    org_id: "x", workspace_id: "x", app_id: "pre", interaction_type: "call", initial_language_name: "Tamil",
    initial_bot_message: SAMPLE_TICKET.agent.greeting,
    agent_variables: { user_name: "Asha", call_token: SAMPLE_TICKET.agent.callToken },
  });
  expect(on.connected).toHaveBeenCalledExactlyOnceWith("interaction-1");
  expect(on.state.mock.calls.flat()).toEqual(["connecting", "listening"]);
  expect(on.ended).not.toHaveBeenCalled();
  expect((await begin({ lab: true })).agent.options.customHeaders).toEqual({ "X-Lab": "1" });
});

it("passes on speech, text, level and saved changes", async () => {
  const { on, agent } = await live();
  agent.options.stateCallback("speaking");
  await agent.options.transcriptCallback({ role: "bot", content: "Nice, Asha" });
  await agent.options.transcriptCallback({ role: "user", content: "Hello" });
  await agent.options.transcriptCallback({ role: "user", content: "" });
  agent.options.audioLevelCallback({ rms: 0.1 });
  agent.options.audioLevelCallback({ rms: 0.9 });
  expect(on.state).toHaveBeenLastCalledWith("speaking");
  expect(on.line.mock.calls.flat()).toEqual([
    // The service sends no words for the greeting, only its sound.
    { who: "coach", text: SAMPLE_TICKET.engine === "voice_agent" && SAMPLE_TICKET.agent.greeting },
    { who: "coach", text: "Nice, Asha" }, { who: "you", text: "Hello" },
  ]);
  expect(on.level.mock.calls.flat()).toEqual([0.4, 1]);

  await agent.options.eventCallback({ type: "server.event.variable_update" });
  expect(on.changed).not.toHaveBeenCalled();
  await agent.options.eventCallback({ type: "server.event.tool_call" });
  expect(on.changed).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_500);
  expect(on.changed).toHaveBeenCalledTimes(2);
});

it("ends once when the user hangs up, although the SDK reports it more than once", async () => {
  const { engine, on, agent } = await live();
  await engine.stop();
  await engine.stop();
  await settle();
  expect(on.ended).toHaveBeenCalledExactlyOnceWith({ by: "user" });
  expect(agent.stops).toBe(1);
  expect(agent.options.audioInterface.isOpen).toBe(false);
});

it("ends once when the coach hangs up twice, and lets go of the microphone", async () => {
  const { on, agent } = await live();
  expect(agent.options.audioInterface.isOpen).toBe(true);
  await agent.options.endCallback();
  await agent.options.endCallback();
  agent.close("agent");
  await settle();
  expect(on.ended).toHaveBeenCalledExactlyOnceWith({ by: "coach" });
  expect(agent.stops).toBe(1);
  expect(agent.options.audioInterface.isOpen).toBe(false);
});

it("lets the goodbye finish, unless the user hangs up", async () => {
  const second = new Uint8Array(32_000);
  const first = await live();
  await first.agent.options.audioInterface.output(second, 16000);
  await first.agent.options.audioInterface.output(second, 16000);
  await first.agent.options.endCallback();
  await vi.advanceTimersByTimeAsync(1_900);
  expect(first.on.ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(first.on.ended).toHaveBeenCalledExactlyOnceWith({ by: "coach" });

  const other = await live();
  await other.agent.options.audioInterface.output(second, 16000);
  await other.agent.options.endCallback();
  await other.engine.stop();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(other.on.ended).toHaveBeenCalledExactlyOnceWith({ by: "user" });
});

it.each([["network", "network"], ["error", "error"]])("ends when the line is lost: %s", async (initiatedBy, by) => {
  const { on, agent } = await live();
  if (by === "error") agent.options.telemetryCallback({ name: "ws_error", properties: {} });
  agent.close(initiatedBy);
  await settle();
  expect(on.ended).toHaveBeenCalledExactlyOnceWith({ by, reason: "connection_lost" });
  expect(agent.options.audioInterface.isOpen).toBe(false);
});

it("says when the microphone is refused, before or after the call is connected", async () => {
  FakeAudio.micError = new DOMException("no", "NotAllowedError");
  const early = await begin();
  expect(early.outcome).toHaveBeenCalledExactlyOnceWith("mic");
  expect(early.on.ended).not.toHaveBeenCalled();
  expect(early.agent.stops).toBeGreaterThan(0);

  let answer = () => {};
  FakeAudio.waitForMic = new Promise((resolve) => (answer = resolve));
  const late = await live();
  answer();
  await settle();
  expect(late.on.ended).toHaveBeenCalledExactlyOnceWith({ by: "error", reason: "mic" });
});

it("gives up after 20 seconds, and closes a line or a microphone that opens later", async () => {
  let give = () => {};
  FakeAgent.link = () => new Promise((resolve) => (give = resolve));
  const { on, outcome, agent } = await begin();
  await vi.advanceTimersByTimeAsync(19_999);
  expect(outcome).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(outcome).toHaveBeenCalledExactlyOnceWith("timeout");
  give();
  await settle();
  agent.connect();
  await settle();
  expect(agent.isLineOpen).toBe(false);
  expect(agent.options.audioInterface.isOpen).toBe(false);
  expect(on.connected).not.toHaveBeenCalled();
  expect(on.ended).not.toHaveBeenCalled();

  FakeAgent.link = async () => {};
  let answer = () => {};
  FakeAudio.waitForMic = new Promise((resolve) => (answer = resolve));
  const slowMic = await begin();
  await vi.advanceTimersByTimeAsync(20_000);
  answer();
  await settle();
  expect(slowMic.outcome).toHaveBeenCalledExactlyOnceWith("timeout");
  expect(slowMic.agent.options.audioInterface.isOpen).toBe(false);
});

it.each([[429, "limit"], [401, "auth"], [403, "auth"], [404, "network"], [502, "network"], [undefined, "network"]])(
  "a link refused with %s is reported as %s",
  async (statusCode, reason) => {
    FakeAgent.link = async () => Promise.reject(Object.assign(new Error("secret-address"), { statusCode }));
    const { on, outcome } = await begin();
    expect(outcome).toHaveBeenCalledExactlyOnceWith(reason);
    expect(on.ended).not.toHaveBeenCalled();
  },
);

it("a line that closes before the call is connected is a failed start", async () => {
  const { on, outcome, agent } = await begin();
  agent.close("network");
  await settle();
  expect(outcome).toHaveBeenCalledExactlyOnceWith("network");
  expect(on.ended).not.toHaveBeenCalled();
});

it("counts only once the coach speaks, and gives up on one who stays silent for 12 seconds", async () => {
  const { on, outcome, agent } = await begin();
  await vi.advanceTimersByTimeAsync(19_000);
  agent.connect({ isSilent: true });
  await agent.options.transcriptCallback({ role: "user", content: "Hello?" });
  await vi.advanceTimersByTimeAsync(11_999);
  expect(on.connected).not.toHaveBeenCalled();
  expect(outcome).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(outcome).toHaveBeenCalledExactlyOnceWith("timeout");
  expect(agent.isLineOpen).toBe(false);
  expect(agent.options.audioInterface.isOpen).toBe(false);
  expect(on.ended).not.toHaveBeenCalled();

  const late = await begin();
  late.agent.connect({ isSilent: true });
  await vi.advanceTimersByTimeAsync(11_999);
  await late.agent.options.transcriptCallback({ role: "bot", content: "Hi Asha" });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(late.outcome).toHaveBeenCalledExactlyOnceWith("started");
  expect(late.on.connected).toHaveBeenCalledExactlyOnceWith("interaction-1");
  expect(late.on.ended).not.toHaveBeenCalled();
});

it("a coach who hangs up before the first word is a failed start", async () => {
  const { on, outcome, agent } = await begin();
  agent.connect({ isSilent: true });
  agent.close("agent");
  await settle();
  expect(outcome).toHaveBeenCalledExactlyOnceWith("network");
  expect(on.ended).not.toHaveBeenCalled();
});

it("hanging up while it connects is an ending by the user, not a failure", async () => {
  const { engine, on, outcome, agent } = await begin();
  await engine.stop();
  agent.connect();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(outcome).toHaveBeenCalledExactlyOnceWith("started");
  expect(on.ended).toHaveBeenCalledExactlyOnceWith({ by: "user" });
  expect(on.connected).not.toHaveBeenCalled();
});

it.each([
  ["stopped before it starts", "stop"], ["aborted before it starts", "before"], ["aborted while the voice package loads", "loading"],
])("never opens a line or a microphone when it is %s", async (_, when) => {
  const engine = voiceAgentEngine();
  const on = listener();
  const control = new AbortController();
  if (when === "stop") await engine.stop();
  if (when === "before") control.abort();
  const started = engine.start(SAMPLE_TICKET, on, control.signal);
  if (when === "loading") control.abort();
  await started;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(FakeAgent.made).toBe(0);
  expect(on.ended).toHaveBeenCalledExactlyOnceWith({ by: "user" });
  expect(on.connected).not.toHaveBeenCalled();
  console.log("the console is back");
  expect(print).toHaveBeenCalledTimes(1);
});

it("closes the line and the microphone when the page goes away, at any later point", async () => {
  let give = () => {};
  FakeAgent.link = () => new Promise((resolve) => (give = resolve));
  const linking = await begin();
  linking.control.abort();
  give();
  await settle();
  expect(linking.agent.isLineOpen).toBe(false);
  expect(linking.agent.options.audioInterface.isOpen).toBe(false);
  expect(linking.on.ended).toHaveBeenCalledExactlyOnceWith({ by: "user" });

  FakeAgent.link = async () => {};
  const { on, agent, control } = await live();
  expect(agent.options.audioInterface.isOpen).toBe(true);
  control.abort();
  await settle();
  expect(agent.options.audioInterface.isOpen).toBe(false);
  expect(on.ended).toHaveBeenCalledExactlyOnceWith({ by: "user" });
});

it("does not wait more than 2 seconds for the SDK to stop", async () => {
  const { engine, on } = await live();
  FakeAgent.neverStops = true;
  const stopped = vi.fn();
  void engine.stop().then(stopped);
  await settle();
  expect(on.ended).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1_999);
  expect(stopped).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(stopped).toHaveBeenCalled();
});

it("keeps a mute that was set before the call was connected", async () => {
  const { engine, agent } = await begin();
  engine.setMuted(true);
  agent.isMuted = false;
  agent.connect();
  expect(agent.isMuted).toBe(true);
  engine.setMuted(false);
  expect(agent.isMuted).toBe(false);
});

it("keeps the SDK out of the console during a call, also when two calls overlap", async () => {
  const realError = console.error;
  const error = (console.error = vi.fn());
  try {
    const first = await live();
    console.error("Raw message:", { content: "private words" });
    console.error("WebSocket error:", { target: { url: "secret-address" } });
    console.error("Error processing WebSocket message:", new SyntaxError("private words"));
    console.error("Failed to parse server message:", new SyntaxError("private words"));
    console.error("a real problem");
    expect(print).not.toHaveBeenCalled();
    expect(error.mock.calls).toEqual([["a real problem"]]);

    FakeAgent.neverStops = true;
    void first.engine.stop();
    const second = await live();
    await vi.advanceTimersByTimeAsync(2_000);
    console.log("still quiet");
    expect(print).not.toHaveBeenCalled();
    void second.engine.stop();
    await vi.advanceTimersByTimeAsync(2_000);
    console.log("back");
    expect(print.mock.calls).toEqual([["back"]]);
  } finally {
    console.error = realError;
  }
});

it.each([
  ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", 5, 1.5], ["an Android phone", "Mozilla/5.0 (Linux; Android 15; Pixel 9)", 5, 1.5],
  ["an iPad", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, 1.5], ["a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, 1],
  ["a Windows laptop with a touch screen", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10, 1],
])("on %s the coach is as loud as it should be", async (_, userAgent, maxTouchPoints, gain) => {
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
  try {
    expect((await live()).agent.options.audioInterface.outputGain).toBe(gain);
  } finally {
    vi.unstubAllGlobals();
  }
});
