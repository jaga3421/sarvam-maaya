import { Socket } from "node:net";
import { afterEach } from "vitest";

// Tests never reach a real network. Replacing fetch covers our own code; replacing the socket's
// connect covers packages that open their own connection, such as web-push.
// Code under test may catch the error and fall back, so each attempt also fails the test.

const attempts: string[] = [];

function refuse(how: string): Error {
  attempts.push(how);
  return new Error(`Network is blocked in tests (${how}). Use a fake.`);
}

globalThis.fetch = async () => {
  throw refuse("fetch");
};

Socket.prototype.connect = () => {
  throw refuse("socket");
};

/** For the tests of this block only: returns the attempts so far and forgets them. */
export function takeNetworkAttempts(): string[] {
  return attempts.splice(0);
}

afterEach(() => {
  const made = takeNetworkAttempts();
  if (made.length > 0) throw new Error(`This test tried to reach the network: ${made.join(", ")}`);
});

// A key in the shell must not reach a test either.
delete process.env.SARVAM_API_KEY;
delete process.env.sarvam_key;
process.env.SARVAM_FAKE = "1";
