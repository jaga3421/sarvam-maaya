// Watches what the page does during a test, so that the owner does not need developer tools on a phone.

export interface Findings {
  /** Where the live line goes. Only the host: the whole address opens the call. */
  socketHost: string | null;
  /** How often this page asked for the microphone, and how often the browser had no answer saved yet. */
  micRequests: number;
  micUndecided: number;
  requests: number;
  requestsWithKey: number;
  scripts: number;
  /** Blocked, or too slow. They were not searched. */
  scriptsUnread: number;
  scriptsWithWord: number;
  scriptsWithValue: number;
}

// Written with [-], so that this file does not match its own search.
const WORD = /api[-]?key/i;
/** The word followed by a text long enough to be a key. */
const VALUE = /api[-]?key["'`]?\s*[:=,]\s*["'`][\w.-]{16,}["'`]/i;

const SEARCH_MS = 5_000;

/** Undefined where the browser cannot tell. */
export async function micPermission(): Promise<PermissionState | undefined> {
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state;
  } catch {
    return undefined;
  }
}

async function searchScripts(): Promise<Pick<Findings, "scripts" | "scriptsUnread" | "scriptsWithWord" | "scriptsWithValue">> {
  const loaded = performance.getEntriesByType("resource").map((entry) => entry.name);
  const tags = [...document.scripts].map((script) => script.src);
  const addresses = [...new Set([...loaded, ...tags])].filter((address) => /\.js(?:\?|$)/.test(address));
  const signal = AbortSignal.timeout(SEARCH_MS);
  const texts = await Promise.all(
    // Extensions and blocked scripts cannot be read. They are not ours.
    addresses.map((address) => fetch(address, { signal }).then((response) => response.text()).catch(() => null)),
  );
  const read = [...texts.filter((text) => text !== null), ...[...document.scripts].map((script) => script.text)].filter(Boolean);
  return {
    scripts: read.length,
    scriptsUnread: texts.filter((text) => text === null).length,
    scriptsWithWord: read.filter((text) => WORD.test(text)).length,
    scriptsWithValue: read.filter((text) => VALUE.test(text)).length,
  };
}

/** Starts watching. `finish` puts everything back and says what was seen. */
export function watchPage(): { finish(): Promise<Findings> } {
  const realFetch = window.fetch;
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  const realAsk = devices?.getUserMedia;
  const seen = { socketHost: null as string | null, micRequests: 0, micUndecided: 0, requests: 0, requestsWithKey: 0 };

  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    seen.requests++;
    const address = decodeURIComponent(request.url);
    const isSent = [...request.headers].some(([name, value]) => WORD.test(name) && value !== "");
    if (isSent || /api[-]?key=[^&]/i.test(address)) seen.requestsWithKey++;
    const response = await realFetch(input, init);
    if (response.ok && new URL(request.url).pathname.startsWith("/api/voice-link/")) {
      const reply = (await response.clone().json().catch(() => null)) as { url?: string } | null;
      if (reply?.url && URL.canParse(reply.url)) seen.socketHost = new URL(reply.url).host;
    }
    return response;
  };
  if (devices && realAsk) {
    devices.getUserMedia = async (wanted) => {
      seen.micRequests++;
      if ((await micPermission()) === "prompt") seen.micUndecided++;
      return realAsk.call(devices, wanted);
    };
  }

  return {
    async finish() {
      window.fetch = realFetch;
      if (devices && realAsk) devices.getUserMedia = realAsk;
      return { ...seen, ...(await searchScripts()) };
    },
  };
}
