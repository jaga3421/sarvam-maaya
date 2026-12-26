import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { timedFetch } from "@/adapters/auth/fetch";
import { connectVisitor, verifiedVisitor } from "@/adapters/auth/session";
import { connectServer, connectSession } from "@/adapters/supabase/client";

// Supabase is played by a list of answers. "lost" is a connection that breaks, "silent" one that never answers.
type Step = "lost" | "silent" | (() => Response);
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let steps: Step[] = [];
let asked: string[] = [];

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const keySet = (...kids: string[]) => json({ keys: kids.map((kid) => ({ ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig", key_ops: ["verify"] })) });
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
function tokenOf(kid: string, life = 3_600, alg = "ES256"): string {
  const text = `${part({ alg, kid, typ: "JWT" })}.${part({ sub: "somebody", role: "authenticated", is_anonymous: true, session_id: "first", iat: now(), exp: now() + life })}`;
  return `${text}.${sign("sha256", Buffer.from(text), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}
/** A project of its own for each test, because the keys stay in the module. */
let auth = { url: "", publishableKey: "public" };
const visitorOf = (access_token: string, life = 3_600) => {
  const session = { access_token, refresh_token: "again", token_type: "bearer", expires_in: life, expires_at: now() + life, user: { id: "somebody" } };
  const cookies = { getAll: () => [{ name: "maaya_auth", value: `base64-${part(session)}` }], set: () => {} };
  return { who: () => verifiedVisitor(connectVisitor(auth, cookies, true), auth), db: connectSession(auth, cookies, true) };
};
const KEYS = "GET /auth/v1/.well-known/jwks.json";
const LOAD = "POST /rest/v1/rpc/load_user_doc";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  [steps, asked] = [[], []];
  auth = { ...auth, url: `https://${randomUUID()}.example.com` };
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    asked.push(`${init.method ?? "GET"} ${new URL(input).pathname}`);
    const step = steps.shift();
    if (!step) throw new Error("one request too many");
    if (step === "lost") throw new TypeError("fetch failed");
    if (step === "silent") return new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason as Error)));
    return step();
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reads the keys once for several requests at once, and again after ten minutes", async () => {
  steps = [keySet("a"), keySet("a")];
  const visitor = { userId: "somebody", isAnonymous: true, email: null, session: { id: "first", seconds: 3_600 } };
  expect(await Promise.all([1, 2, 3, 4].map(() => visitorOf(tokenOf("a")).who()))).toEqual([visitor, visitor, visitor, visitor]);
  vi.advanceTimersByTime(9 * 60_000);
  await visitorOf(tokenOf("a")).who();
  expect(asked).toEqual([KEYS]);
  vi.advanceTimersByTime(60_000);
  expect(await visitorOf(tokenOf("a")).who()).toEqual(visitor);
  expect(asked).toEqual([KEYS, KEYS]);
});

it("an unknown key makes it ask again, but not more often than every half minute", async () => {
  steps = [keySet("a"), keySet("a", "b")];
  expect(await visitorOf(tokenOf("made-up")).who()).toBeNull();
  for (let i = 0; i < 20; i++) expect(await visitorOf(tokenOf(`made-up-${i}`)).who()).toBeNull();
  expect(asked).toEqual([KEYS]);
  vi.advanceTimersByTime(30_000);
  // The project has a new key since, and many come at once.
  const all = await Promise.all(["b", "b", "made-up", "a"].map((kid) => visitorOf(tokenOf(kid)).who()));
  expect(all.map(Boolean)).toEqual([true, true, false, true]);
  expect(asked).toEqual([KEYS, KEYS]);
});

it("refuses a changed token and one that names another way of signing, and asks nobody about it", async () => {
  steps = [keySet("a")];
  const [head, , signature] = tokenOf("a").split(".");
  const changed = `${head}.${part({ sub: "somebody-else", exp: now() + 3_600 })}.${signature}`;
  for (const token of [changed, tokenOf("a", 3_600, "HS256"), tokenOf("a", 3_600, "none"), "no.token.here", ""]) expect(await visitorOf(token).who()).toBeNull();
  expect(asked).toEqual([KEYS]);
});

it("a project without published keys is asked about each session", async () => {
  steps = [json({ keys: [] }), json({ id: "somebody" }), json({ code: "bad_jwt" }, 403)];
  // The library looks for the keys itself too, and then asks for the user.
  steps.splice(1, 0, json({ keys: [] }));
  steps.splice(3, 0, json({ keys: [] }));
  expect(await visitorOf(tokenOf("x")).who()).toMatchObject({ userId: "somebody" });
  expect(await visitorOf(tokenOf("x")).who()).toBeNull();
});

it.each<[string, Step]>([["a lost connection", "lost"], ["a 5xx", json({}, 503)], ["half an answer", () => new Response(new ReadableStream({ start: (body) => body.error(new TypeError("terminated")) }))]])(
  "asks once more for the keys and for a person after %s", async (_, failing) => {
    steps = [failing, keySet("a"), failing, json({ doc: 1 }), failing, json(null)];
    const { who, db } = visitorOf(tokenOf("a"));
    expect(await who()).toMatchObject({ userId: "somebody" });
    expect(await db.call("load_user_doc", { p_user_id: "somebody" })).toEqual({ doc: 1 });
    expect(await connectServer({ ...auth, secretKey: "secret" }).call("load_user_doc", { p_user_id: "somebody" })).toBeNull();
    expect(asked).toEqual([KEYS, KEYS, LOAD, LOAD, LOAD, LOAD]);
  });

it("asks no third time, and then says that it could not check", async () => {
  steps = ["lost", json({}, 500), "lost", "lost", json({}, 500), json({}, 502)];
  const { who, db } = visitorOf(tokenOf("a"));
  await expect(who()).rejects.toThrow("did not give its keys (500)");
  await expect(who()).rejects.toThrow("fetch failed");
  await expect(db.call("load_user_doc", { p_user_id: "somebody" })).rejects.toThrow("Supabase load_user_doc failed");
  expect(asked).toEqual([KEYS, KEYS, KEYS, KEYS, LOAD, LOAD]);
});

it("a refusal is an answer, and is not asked again", async () => {
  steps = [json({ code: "42501", message: "no" }, 403)];
  await expect(visitorOf(tokenOf("a")).db.call("load_user_doc", { p_user_id: "somebody" })).rejects.toMatchObject({ code: "NOT_SIGNED_IN" });
  expect(asked).toEqual([LOAD]);
});

it.each<[string, Step]>([["a lost connection", "lost"], ["a 5xx", json({}, 503)]])("never sends a save, a minute or a deletion again after %s", async (_, failing) => {
  const server = connectServer({ ...auth, secretKey: "secret" });
  steps = [failing, failing, failing];
  await expect(server.call("commit_user_doc", {})).rejects.toThrow("failed");
  await expect(server.call("reserve_minutes", {})).rejects.toThrow("failed");
  await expect(server.removeUser("00000000-0000-4000-8000-000000000000")).rejects.toThrow("failed");
  expect(asked).toHaveLength(3);
});

it("does not repeat a renewal itself, and stops both tries of a read when the caller does", async () => {
  steps = ["lost", "silent"];
  await expect(timedFetch(`${auth.url}/auth/v1/token?grant_type=refresh_token`, { method: "POST" })).rejects.toThrow("fetch failed");
  const stop = new AbortController();
  const reading = timedFetch(`${auth.url}/rest/v1/rpc/load_user_doc`, { method: "POST", signal: stop.signal });
  stop.abort(new Error("stopped"));
  await expect(reading).rejects.toThrow("stopped");
  expect(asked).toHaveLength(2);
});

it("a read without any answer gets its second try after four seconds, and ends after eight", async () => {
  const clocks: [number, AbortController][] = [];
  const limits = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const clock = new AbortController();
    clocks.push([ms, clock]);
    return clock.signal;
  });
  const runOut = (index: number) => clocks[index]![1].abort(new Error(`no answer in ${clocks[index]![0]} ms`));
  const read = () => timedFetch(`${auth.url}/rest/v1/rpc/load_user_doc`, { method: "POST" });
  try {
    steps = ["silent", json(7), "silent", "silent"];
    const first = read();
    runOut(1);
    expect(await (await first).json()).toBe(7);

    const second = read();
    runOut(3);
    await vi.waitFor(() => expect(asked).toHaveLength(4));
    runOut(2);
    await expect(second).rejects.toThrow("no answer in 8000 ms");
    expect(clocks.map(([ms]) => ms)).toEqual([8_000, 4_000, 8_000, 4_000]);
  } finally {
    limits.mockRestore();
  }
});
