import { vi } from "vitest";

export const ORIGIN = "http://localhost:3000";
export const CODE = "test-invite-code";

let logged: string[] = [];

/** Settings and a silent log. The stores stay the same between tests, so tests use their own addresses and users. */
export function setUpServer(): void {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  vi.stubEnv("SESSION_SECRET", "test-only-session-secret-that-is-long-enough-000");
  vi.stubEnv("INVITE_REQUIRED", "1");
  vi.stubEnv("INVITE_CODE", CODE);
  vi.stubEnv("STORE", "memory");
  vi.stubEnv("VERCEL", "");
  logged = [];
  const keep = (line: string) => void logged.push(line);
  vi.spyOn(console, "info").mockImplementation(keep);
  vi.spyOn(console, "error").mockImplementation(keep);
}

/** Every line logged in this test. */
export const lines = (): unknown[] => logged.map((line) => JSON.parse(line) as unknown);

/** A write from our own page. Pass null to leave a header out, or a string to send it as the body unchanged. */
export function post(path: string, body: unknown, headers: Record<string, string | null> = {}): Request {
  const all = { origin: ORIGIN, "content-type": "application/json", ...headers };
  const sent = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null);
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: sent,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
