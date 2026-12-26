import type { Page } from "@playwright/test";

// Stands in for the voice service, so that the real voice package can run in the browser without one.

const SOCKET = "wss://voice.test/socket?ticket=opens-one-call";

/** Half a second of a quiet tone, as the 16-bit sound that the agent sends. */
function sound(): string {
  const samples = Int16Array.from({ length: 8_000 }, (_, i) => Math.round(4_000 * Math.sin(i / 8)));
  return Buffer.from(samples.buffer).toString("base64");
}

/** Stands in for Sarvam. Returns what the page sent, and a way to speak for the agent. */
export async function fakeSarvam(page: Page) {
  const headers: Record<string, string>[] = [];
  const messages: Record<string, unknown>[] = [];
  let send: (message: Record<string, unknown>) => void = () => {};
  let drop = () => {};
  await page.route("**/api/voice-link/**", (route) => {
    headers.push(route.request().headers());
    return route.fulfill({ json: { url: SOCKET, reference_id: "ref-1" } });
  });
  await page.routeWebSocket(/voice\.test/, (socket) => {
    send = (message) => socket.send(JSON.stringify(message));
    drop = () => void socket.close({ code: 1011, reason: "gone" });
    socket.onMessage((text) => {
      const message = JSON.parse(String(text)) as Record<string, unknown>;
      messages.push(message);
      if (message.type !== "client.action.interaction_start") return;
      send({ type: "server.action.interaction_connected", interaction_id: "interaction-1", reference_id: "ref-1" });
      send({ type: "server.event.transcription", role: "bot", content: "Hi Asha, ready?" });
      send({ type: "server.media.audio_chunk", audio_base64: sound(), status: "pending" });
      send({ type: "server.media.audio_chunk", status: "completed" });
    });
  });
  return { headers, messages, send: (message: Record<string, unknown>) => send(message), drop: () => drop() };
}

/** Remembers every microphone the page opens. Gives the number of those that are on. */
export async function watchMicrophones(page: Page) {
  await page.addInitScript(() => {
    const opened: MediaStreamTrack[] = [];
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (wanted) => {
      const stream = await ask(wanted);
      opened.push(...stream.getTracks());
      return stream;
    };
    Object.assign(window, { microphones: opened });
  });
  const count = (state: string) => page.evaluate((state) =>
    (window as unknown as { microphones: MediaStreamTrack[] }).microphones.filter((track) => !state || track.readyState === state).length, state);
  return { on: () => count("live"), opened: () => count("") };
}
