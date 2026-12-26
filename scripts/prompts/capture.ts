/** One request as it would have left the app. The key is in a header, and headers are not kept. */
export interface Sent { address: string; fields: Record<string, unknown>; waitMs: number | null }

const parsed = (value: string): unknown => {
  if (!/^[[{]/.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const fieldsOf = (body: unknown): Record<string, unknown> => (body instanceof FormData
  ? Object.fromEntries([...body.entries()].map(([name, value]) => [name, typeof value === "string" ? parsed(value) : `the file (${value.type})`]))
  : JSON.parse(String(body)) as Record<string, unknown>);

/** Runs the real code up to the network and keeps the first request. Nothing leaves this machine: the reply is always a refusal. */
export async function capture(work: () => Promise<unknown>): Promise<Sent> {
  const [realFetch, realTimeout, realError] = [globalThis.fetch, AbortSignal.timeout, console.error];
  let sent: Sent | undefined;
  let waitMs: number | null = null;
  AbortSignal.timeout = (ms) => {
    waitMs = ms;
    return new AbortController().signal;
  };
  globalThis.fetch = async (input, init) => {
    sent ??= { address: String(input), fields: fieldsOf(init?.body), waitMs };
    return new Response("{}", { status: 500 });
  };
  // The adapters log the refusal.
  console.error = () => {};
  let problem: unknown;
  try {
    await work();
  } catch (error) {
    problem = error;
  } finally {
    globalThis.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
    console.error = realError;
  }
  if (!sent) throw new Error("This prompt was not sent", { cause: problem });
  return sent;
}
