import { type NetConnectOpts, Socket } from "node:net";
import { afterEach } from "vitest";

// Tests never reach a real network. Replacing fetch covers our own code; replacing the socket's
// connect covers packages that open their own connection, such as web-push.
// Code under test may catch the error and fall back, so each attempt also fails the test.

interface Block {
  attempts: string[];
  /** The one address that may be reached. Null means none. */
  allowed: { host: string; hostname: string; port: string } | null;
  fetch: typeof fetch;
  connect: Socket["connect"];
}

// Kept on globalThis, so that a second copy of this module shares it and never wraps the block itself.
const shared = globalThis as typeof globalThis & { networkBlock?: Block };
const block = (shared.networkBlock ??= {
  attempts: [],
  allowed: null,
  fetch: globalThis.fetch,
  connect: Socket.prototype.connect,
});

function refuse(how: string): Error {
  block.attempts.push(how);
  return new Error(`Network is blocked in tests (${how}). Use a fake.`);
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.host !== block.allowed?.host) throw refuse("fetch");
  return block.fetch(input, init);
};

Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  // Node passes its own calls as one list: [options, callback].
  const options = (Array.isArray(args[0]) ? args[0][0] : args[0]) as Partial<NetConnectOpts & { host: string; port: number }>;
  const { allowed } = block;
  if (!allowed || options?.host !== allowed.hostname || String(options.port) !== allowed.port) throw refuse("socket");
  return Reflect.apply(block.connect, this, args) as Socket;
} as Socket["connect"];

/** Only for the opt-in run of the store tests against a test database. It lasts for one test file. */
export function allowNetworkTo(address: string): void {
  const { host, hostname, port, protocol } = new URL(address);
  block.allowed = { host, hostname, port: port || (protocol === "https:" ? "443" : "80") };
}

/** For the tests of this block only: returns the attempts so far and forgets them. */
export function takeNetworkAttempts(): string[] {
  return block.attempts.splice(0);
}

afterEach(() => {
  const made = takeNetworkAttempts();
  if (made.length > 0) throw new Error(`This test tried to reach the network: ${made.join(", ")}`);
});

// A key in the shell must not reach a test either.
delete process.env.SARVAM_API_KEY;
delete process.env.sarvam_key;
delete process.env.SARVAM_VOICE_API_KEY;
delete process.env.sarvam_voice_key;
process.env.SARVAM_FAKE = "1";
