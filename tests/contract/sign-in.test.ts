import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as remember } from "@/app/api/v1/devices/route";
import { GET as home } from "@/app/api/v1/home/route";
import { DELETE as deleteMe } from "@/app/api/v1/me/route";
import { POST as askToken, PUT as keep } from "@/app/api/v1/session/guest/route";
import { DELETE as leave, POST as enter, PUT as replace } from "@/app/api/v1/session/route";
import type { HomeView } from "@/contracts/calls";
import type { AccountRequest } from "@/contracts/session";
import { changePassword, keepGuest, logIn, signUp } from "@/features/login/password";
import { proxy } from "@/proxy";
import { seal } from "@/server/cookies";
import { getDeps, getStores } from "@/server/container";
import { inviteMark } from "@/server/invite";
import { accountOfVisitor, getActor, ownerOf, ownerOfVisitor, placeOfVisitor } from "@/server/session";
import { createCall, ringAfter } from "@/services/ring";
import { lines, ORIGIN, post, setUpServer } from "../routes/setup";
import { allowNetworkTo } from "../setup/no-network";
import { psql, rowsOf } from "./psql";

// The sign-in with STORE=supabase, on the stand-ins of `pnpm test:db`. A real project is not asked.
const { SUPABASE_TEST_URL: url, SUPABASE_TEST_PUBLISHABLE_KEY: key, SUPABASE_TEST_SECRET_KEY: secret, KV_TEST_URL: kv, KV_TEST_TOKEN: kvToken } = process.env;

type Cookie = { name: string; value: string; options?: { httpOnly?: boolean; maxAge?: number } };
/** What one browser keeps. */
class Browser {
  readonly jar = new Map<string, Cookie>();
  getAll = () => [...this.jar.values()].map(({ name, value }) => ({ name, value }));
  get = (name: string) => this.jar.get(name);
  has = (name: string) => this.jar.has(name);
  delete = (name: string) => void this.jar.delete(name);
  set = (name: string, value: string, options: Cookie["options"] = {}) => void (options.maxAge === 0 ? this.jar.delete(name) : this.jar.set(name, { name, value, options }));
  header = () => this.getAll().map(({ name, value }) => `${name}=${value}`).join("; ");
  session = () => [...this.jar.values()].filter(({ name }) => /^maaya_auth(\.\d)?$/.test(name));
  /** The library as the sign-in page uses it. A script cannot write over a cookie that it cannot see. */
  client = () => createServerClient(url!, key!, {
    cookieOptions: { name: "maaya_auth" },
    cookies: {
      getAll: () => [...this.jar.values()].filter(({ options }) => !options?.httpOnly),
      setAll: (all) => all.forEach(({ name, value, options }) => !this.jar.get(name)?.options?.httpOnly && this.set(name, value, options)),
    },
  });
}
/** Whose request this is, also when two run at once. */
const requests = new AsyncLocalStorage<Browser>();
vi.mock("next/headers", () => ({ cookies: async () => {
  const browser = requests.getStore();
  if (!browser) throw new Error("cookies() was called outside of a request");
  return browser;
} }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => {} }));

const as = <T>(browser: Browser, work: () => Promise<T>): Promise<T> => requests.run(browser, work);
const none = { params: Promise.resolve({}) };
const newBrowser = (): Browser => {
  const browser = new Browser();
  browser.set("maaya_invite", seal({ inv: inviteMark() }));
  return browser;
};
const start = (browser: Browser, persona = "sample_beginner") =>
  as(browser, () => enter(post("/api/v1/session", { persona }, { cookie: browser.header() }), none));
const homeOf = (browser: Browser) => as(browser, () => home(new Request(`${ORIGIN}/api/v1/home`, { headers: { cookie: browser.header() } }), none));
const send = (browser: Browser, handler: typeof enter, path: string, body: unknown, headers: Record<string, string> = {}) =>
  as(browser, () => handler(post(path, body, { cookie: browser.header(), ...headers }), none));
/** What the page sends after Supabase has taken a password. */
const enterWith = (browser: Browser, tokens: AccountRequest, headers?: Record<string, string>) => send(browser, enter, "/api/v1/session", tokens, headers);
const token = async (browser: Browser): Promise<string> => ((await (await send(browser, askToken, "/api/v1/session/guest", {})).json()) as { accessToken: string }).accessToken;
const ways = { url: url!, publishableKey: key!, cookie: "maaya_auth" };
const PASSWORD = "test-first-password";
const deviceOf = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, platform: "desktop", keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } });
const newEmail = () => `${randomUUID()}@example.com`;
const actorOf = (browser: Browser) => as(browser, () => getActor());
const setTimes = (times: { seconds?: number; reuse?: number }) => fetch(`${url}/auth/v1/test/life`, { method: "POST", headers: { apikey: key! }, body: JSON.stringify(times) });
const setLife = (seconds: number) => setTimes({ seconds });
/** What Supabase answers to one refresh token: the next one, or why not. */
async function renew(refresh_token: string): Promise<string> {
  const reply = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: { apikey: key! }, body: JSON.stringify({ refresh_token }) });
  const body = (await reply.json()) as { refresh_token?: string; code?: string };
  return body.refresh_token ?? body.code!;
}
/** The same browser with what it has now, as each of several requests at once takes it along. */
function copyOf(browser: Browser): Browser {
  const copy = new Browser();
  for (const { name, value, options } of browser.jar.values()) copy.set(name, value, options);
  return copy;
}

/** The library in these tests plays a script, which sees no hidden cookies. This shows it all of them. */
function copyForScripts(browser: Browser): Browser {
  const copy = new Browser();
  for (const { name, value } of browser.getAll()) copy.set(name, value);
  return copy;
}

/** "Try with a sample person" as the page does it. */
async function trySample(browser = newBrowser(), persona?: string): Promise<Browser> {
  expect((await start(browser, persona)).status).toBe(401);
  expect((await browser.client().auth.signInAnonymously()).error).toBeNull();
  expect((await start(browser, persona)).status).toBe(201);
  return browser;
}
/** "Sign up" as the page does it. */
async function makeAccount(browser = newBrowser(), email = newEmail()): Promise<{ browser: Browser; email: string }> {
  expect((await enterWith(browser, (await signUp(ways, email, PASSWORD))!)).status).toBe(201);
  return { browser, email };
}

describe.skipIf(!url || !kv)("the sign-in with Supabase", () => {
  beforeAll(() => {
    allowNetworkTo(url!);
    allowNetworkTo(kv!);
  });
  beforeEach(() => {
    setUpServer();
    for (const [name, value] of Object.entries({
      STORE: "supabase", NEXT_PUBLIC_SUPABASE_URL: url!, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key!, SUPABASE_SECRET_KEY: secret!,
      KV_REST_API_URL: kv!, KV_REST_API_TOKEN: kvToken!,
    })) vi.stubEnv(name, value);
  });

  it("starts a sample person without a name, once, and hides the session from scripts", async () => {
    const browser = await trySample();
    const { userId } = await actorOf(browser);
    const doc = await as(browser, () => getStores().store.read({ kind: "user", userId }));
    expect(doc).toMatchObject({ userId, kind: "sample", persona: "sample_beginner", version: 1 });
    expect(browser.session().length).toBeGreaterThan(0);
    expect(browser.session().every(({ options }) => options?.httpOnly)).toBe(true);

    const again = await start(browser, "not_a_beginner");
    expect([again.status, await again.json()]).toEqual([200, { next: "/app/home" }]);
    expect(((await (await homeOf(browser)).json()) as HomeView).displayName).toBe("Asha");
    expect(await as(browser, placeOfVisitor)).toBe("/app/home");
    expect(await as(browser, ownerOfVisitor)).toMatch(/^[\w-]{43}$/);
  });

  it("lets a sample person start fresh, up to the first questions", async () => {
    const browser = await trySample(newBrowser(), "fresh_start");
    expect(await as(browser, placeOfVisitor)).toBe("/app/onboarding");
  });

  it("two taps at once make one person", async () => {
    const browser = newBrowser();
    await browser.client().auth.signInAnonymously();
    const answers = await Promise.all([start(browser), start(browser)]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 201]);
  });

  it("asks for the invite code before both ways", async () => {
    const browser = new Browser();
    await browser.client().auth.signInAnonymously();
    expect((await start(browser)).status).toBe(403);
    const other = new Browser();
    expect((await enterWith(other, (await signUp(ways, newEmail(), PASSWORD))!)).status).toBe(403);
    expect(other.session()).toEqual([]);
  });

  it("signs up with an empty document, and logs in to the same one in another browser", async () => {
    const { browser, email } = await makeAccount();
    const { userId } = await actorOf(browser);
    const doc = (await as(browser, () => getStores().store.read({ kind: "user", userId })))!;
    expect(doc).toMatchObject({ kind: "real", profile: null, workouts: [], sets: [], mistakes: [], calls: [], devices: [] });
    expect(doc).not.toHaveProperty("persona");
    expect(browser.session().length).toBeGreaterThan(0);
    expect(browser.session().every(({ options }) => options?.httpOnly)).toBe(true);
    expect(await as(browser, accountOfVisitor)).toMatchObject({ email, isGuest: false });

    const second = newBrowser();
    const reply = await enterWith(second, await logIn(ways, email.toUpperCase(), PASSWORD));
    expect([reply.status, await reply.json()]).toEqual([200, { next: "/app/onboarding" }]);
    expect((await actorOf(second)).userId).toBe(userId);
    // An account of a real person never becomes a sample.
    expect((await start(browser)).status).toBe(401);
    expect(browser.session()).toEqual([]);
  });

  it("says the same for a wrong password and for an address without an account, and nothing is signed in", async () => {
    const { email } = await makeAccount();
    const refusal = (work: Promise<unknown>) => work.then(() => "no refusal", (error: Error) => error.message);
    const wrong = await refusal(logIn(ways, email, "test-wrong-password"));
    expect(wrong).toBe("This email address and password do not work together. Check both and try again.");
    expect(await refusal(logIn(ways, newEmail(), PASSWORD))).toBe(wrong);
    expect(await refusal(signUp(ways, email, PASSWORD))).toBe(await refusal(signUp(ways, "no address", PASSWORD)));
    expect(await refusal(signUp(ways, newEmail(), "short"))).toBe("Your password is too short. Make it longer.");
  });

  it("refuses tokens that are changed, over, or a guest's, and keeps the session that is there", async () => {
    const { browser, email } = await makeAccount();
    const before = browser.header();
    const good = await logIn(ways, email, PASSWORD);
    const { data } = await newBrowser().client().auth.signInAnonymously();
    const guest = { accessToken: data.session!.access_token, refreshToken: data.session!.refresh_token };
    const ended = await logIn(ways, email, PASSWORD);
    await fetch(`${url}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: key!, authorization: `Bearer ${ended.accessToken}` } });
    const [head, body] = good.accessToken.split(".");
    for (const [name, tokens] of Object.entries({ unsigned: { ...good, accessToken: `${head}.${body}.` }, junk: { accessToken: "x", refreshToken: "x" }, guest, ended })) {
      expect((await enterWith(browser, tokens)).status, name).toBe(401);
      expect(browser.header(), name).toBe(before);
    }
    expect(JSON.stringify(lines())).not.toContain(good.accessToken);
  });

  it("an account takes the place of a guest in the same browser, and gets nothing of theirs", async () => {
    const browser = await trySample();
    const guest = copyOf(browser);
    const { userId } = await actorOf(browser);
    await makeAccount(browser);
    expect((await actorOf(browser)).userId).not.toBe(userId);
    expect(await as(browser, placeOfVisitor)).toBe("/app/onboarding");
    expect((await copyForScripts(guest).client().auth.refreshSession()).error).not.toBeNull();
  });

  it("a guest who started fresh makes an account and stays the same person", async () => {
    const browser = await trySample(newBrowser(), "fresh_start");
    const { userId } = await actorOf(browser);
    const email = newEmail();
    expect(await as(browser, accountOfVisitor)).toMatchObject({ email: null, isGuest: true });
    expect(await keepGuest(ways, await token(browser), email, PASSWORD)).toEqual({ state: "new" });
    // The answer got lost, so the page does it once more. Only the first address and password count.
    expect(await keepGuest(ways, await token(browser), newEmail(), "test-second-password")).toEqual({ state: "earlier", email });
    const kept = await send(browser, keep, "/api/v1/session/guest", {});
    expect([kept.status, await kept.json()]).toEqual([200, { isAccount: true }]);
    expect(await as(browser, accountOfVisitor)).toMatchObject({ email, isGuest: false });
    expect((await actorOf(browser)).userId).toBe(userId);
    expect(browser.session().every(({ options }) => options?.httpOnly)).toBe(true);

    const second = newBrowser();
    expect((await enterWith(second, await logIn(ways, email, PASSWORD))).status).toBe(200);
    expect((await actorOf(second)).userId).toBe(userId);
    // From now on no page gets a token.
    expect((await send(browser, askToken, "/api/v1/session/guest", {})).status).toBe(403);
  });

  it("gives no token to a made-up person, an account or a page about somebody else", async () => {
    expect((await send(await trySample(), askToken, "/api/v1/session/guest", {})).status).toBe(403);
    expect((await send((await makeAccount()).browser, askToken, "/api/v1/session/guest", {})).status).toBe(403);
    const fresh = await trySample(newBrowser(), "fresh_start");
    expect((await send(fresh, askToken, "/api/v1/session/guest", {}, { "x-maaya-owner": ownerOf({ kind: "user", userId: randomUUID() }) })).status).toBe(403);
  });

  /** An account that is open in two browsers, both of which ring. */
  async function twoDevices() {
    const { browser, email } = await makeAccount();
    const other = newBrowser();
    await enterWith(other, await logIn(ways, email, PASSWORD));
    for (const one of [browser, other]) expect((await send(one, remember, "/api/v1/devices", deviceOf())).status).toBe(200);
    return { browser, other, email, actor: await actorOf(browser) };
  }
  const devicesOf = async (browser: Browser, actor: { kind: "user"; userId: string }) => (await as(browser, () => getStores().store.read(actor)))!.devices;
  const isIn = (browser: Browser) => actorOf(browser).then(() => true, () => false);
  const erase = (browser: Browser) => as(browser, () => deleteMe(new Request(`${ORIGIN}/api/v1/me`, {
    method: "DELETE", headers: { origin: ORIGIN, cookie: browser.header(), "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }),
  }), none));

  it("a new password logs out every other device, stops their rings, and goes on here", async () => {
    const { browser, other, email, actor } = await twoDevices();
    await expect(changePassword(ways, email, "test-wrong-password", "test-second-password")).rejects.toThrow("That is not your password now.");
    await expect(changePassword(ways, email, PASSWORD, PASSWORD)).rejects.toThrow("This is your password already.");
    const tokens = await changePassword(ways, email, PASSWORD, "test-second-password");

    // Somebody else has signed in on this device since the page was opened.
    const somebody = (await makeAccount()).browser;
    expect((await send(somebody, replace, "/api/v1/session", tokens, { "x-maaya-owner": ownerOf(actor) })).status).toBe(403);
    expect([await isIn(somebody), await isIn(other)]).toEqual([true, true]);
    expect((await send(browser, replace, "/api/v1/session", tokens, { "x-maaya-owner": ownerOf(actor) })).status).toBe(204);
    expect((await actorOf(browser)).userId).toBe(actor.userId);
    expect(await devicesOf(browser, actor)).toEqual([]);

    // Its short token is good for an hour, and still opens nothing.
    expect((await homeOf(other)).status).toBe(401);
    expect(await as(other, placeOfVisitor)).toBeNull();
    expect((await send(other, remember, "/api/v1/devices", deviceOf())).status).toBe(401);
    expect((await erase(other)).status).toBe(401);
    await expect(logIn(ways, email, PASSWORD)).rejects.toThrow("do not work together");

    // The new password works at once, also on that device, and a second change ends all of that again.
    expect((await enterWith(other, await logIn(ways, email, "test-second-password"))).status).toBe(200);
    expect([await isIn(other), await isIn(browser)]).toEqual([true, true]);
    const next = await changePassword(ways, email, "test-second-password", PASSWORD);
    expect((await send(other, replace, "/api/v1/session", next)).status).toBe(204);
    expect([await isIn(other), await isIn(browser)]).toEqual([true, false]);
  });

  it("without the store of marks reading goes on, and deleting asks Supabase", async () => {
    const { browser, other, email, actor } = await twoDevices();
    const down = [vi.spyOn(getStores().marks!, "read").mockRejectedValue(new Error("down")), vi.spyOn(getStores().marks!, "write").mockRejectedValue(new Error("down"))];
    const tokens = await changePassword(ways, email, PASSWORD, "test-second-password");
    // The page hears that not everything was done, and can send it again. This device is safe already.
    expect((await send(browser, replace, "/api/v1/session", tokens)).status).toBe(500);
    expect([await isIn(browser), await isIn(other)]).toEqual([true, true]);
    expect((await erase(other)).status).toBe(401);
    expect(await devicesOf(browser, actor)).toHaveLength(2);
    down.forEach((one) => one.mockRestore());
    expect((await send(browser, replace, "/api/v1/session", tokens)).status).toBe(204);
    expect([await isIn(browser), await isIn(other)]).toEqual([true, false]);
    expect(await devicesOf(browser, actor)).toEqual([]);
    expect((await erase(browser)).status).toBe(204);
  });

  it("an answer that comes after logging out brings nobody back, whoever is here by then", async () => {
    for (const next of ["nobody", "somebody else"]) {
      await setLife(1);
      const { browser } = await makeAccount().finally(() => setLife(3_600));
      const slow = copyOf(browser);
      const before = slow.header();
      expect((await homeOf(slow)).status).not.toBe(401);   // renews the session, and its answer is still on the way
      expect(slow.header()).not.toBe(before);
      expect((await as(browser, () => leave(new Request(`${ORIGIN}/api/v1/session`, { method: "DELETE", headers: { origin: ORIGIN } }), none))).status).toBe(204);
      if (next !== "nobody") await makeAccount(browser);
      for (const { name, value, options } of slow.session()) browser.set(name, value, options);
      expect(await isIn(browser), next).toBe(false);
      expect(await as(browser, placeOfVisitor)).toBeNull();
      // And from there everybody can start again.
      await makeAccount(browser);
      expect(await isIn(browser)).toBe(true);
    }
  });

  it("a refused try leaves the guest who is there alone", async () => {
    const browser = await trySample(newBrowser(), "fresh_start");
    const { userId } = await actorOf(browser);
    const before = browser.header();
    const tokens = (await signUp(ways, newEmail(), PASSWORD))!;
    const limit = vi.spyOn(getStores().rate, "hit").mockResolvedValue(100_000);
    expect((await enterWith(browser, tokens)).status).toBe(429);
    limit.mockRestore();
    const store = vi.spyOn(getStores().store, "create").mockRejectedValue(new Error("down"));
    expect((await enterWith(browser, tokens)).status).toBe(500);
    store.mockRestore();
    expect(browser.header()).toBe(before);
    expect((await actorOf(browser)).userId).toBe(userId);
    // The same tokens work once the trouble is over.
    expect((await enterWith(browser, tokens)).status).toBe(201);
    expect((await actorOf(browser)).userId).not.toBe(userId);
  });

  it("two people in two browsers get only what is theirs", async () => {
    const [one, two] = [await trySample(), await trySample(newBrowser(), "not_a_beginner")];
    const names = await Promise.all([homeOf(one), homeOf(two)].map(async (reply) => ((await (await reply).json()) as HomeView).displayName));
    expect(names).toEqual(["Asha", "Ravi"]);
    const [a, b] = [await actorOf(one), await actorOf(two)];
    expect(a.userId).not.toBe(b.userId);
    // Even if our code asked for the wrong person.
    expect(await as(two, () => getStores().store.read(a))).toBeNull();
    expect(((await (await homeOf(two)).json()) as HomeView).displayName).toBe("Ravi");
  });

  it("every route refuses a session that was changed, made up, or is our own old cookie", async () => {
    const good = await trySample();
    const { userId } = await actorOf(good);
    const [cookie] = good.session();
    const saved = JSON.parse(Buffer.from(cookie!.value.slice("base64-".length), "base64url").toString()) as { access_token: string; user: object };
    const [head, body, signature] = saved.access_token.split(".") as [string, string, string];
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as object;
    const other = encode({ ...claims, sub: "00000000-0000-4000-8000-000000000000" });
    const wrong = {
      "another person": `${head}.${other}.${signature}`, "no signature": `${head}.${body}.`, "alg none": `${encode({ alg: "none", typ: "JWT" })}.${other}.x`, "no token": "x",
    };
    const browsers = Object.entries(wrong).map(([name, access_token]) => {
      const browser = newBrowser();
      browser.set("maaya_auth", `base64-${encode({ ...saved, access_token })}`);
      return [name, browser] as const;
    });
    const old = newBrowser();
    old.set("maaya_session", seal({ uid: userId }));
    const junk = newBrowser();
    junk.set("maaya_auth", "base64-%%%");

    const files = globSync("src/app/api/v1/**/route.ts").filter((file) => /signedIn: true/.test(readFileSync(file, "utf8")));
    expect(files.length).toBeGreaterThan(15);
    for (const file of files) {
      const routes = (await import(/* @vite-ignore */ `../../${file}`)) as Record<string, (request: Request, context: object) => Promise<Response>>;
      for (const method of ["GET", "POST", "PUT", "DELETE"].filter((name) => name in routes)) {
        for (const [name, browser] of [...browsers, ["our old cookie", old] as const, ["junk", junk] as const, ["none", newBrowser()] as const]) {
          const reply = await as(browser, () => routes[method]!(
            new Request(`${ORIGIN}/api/v1/x`, { method, headers: { origin: ORIGIN, cookie: browser.header() }, ...(method !== "GET" && { body: "{}" }) }), { params: Promise.resolve({ id: userId, setId: userId }) }));
          expect([reply.status, ((await reply.json()) as { error: { code: string } }).error.code], `${method} ${file}: ${name}`).toEqual([401, "NOT_SIGNED_IN"]);
        }
      }
    }
    expect((await homeOf(good)).status).toBe(200);
  });

  it("renews a session before a page and in a route, and says so to the browser", async () => {
    await setLife(1);
    const browser = await trySample().finally(() => setLife(3_600));
    const before = browser.header();
    const request = new NextRequest(`${ORIGIN}/app/home`, { headers: { cookie: before } });
    const response = await proxy(request);
    const sent = response.cookies.getAll().filter(({ name }) => name.startsWith("maaya_auth"));
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every(({ httpOnly }) => httpOnly)).toBe(true);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    // What the page reads in this same request is the new session too.
    expect(response.headers.get("x-middleware-request-cookie")).toContain(sent[0]!.value);
    expect(response.headers.get("content-security-policy")).toContain(`connect-src 'self' wss://*.sarvam.ai ${url}`);
    for (const { name, value, maxAge } of sent) browser.set(name, value, { httpOnly: true, ...(maxAge !== undefined && { maxAge }) });
    expect((await homeOf(browser)).status).toBe(200);

    await setLife(1);
    const other = await trySample().finally(() => setLife(3_600));
    const old = other.header();
    expect((await homeOf(other)).status).toBe(200);
    expect(other.header()).not.toBe(old);
  });

  it("the stand-in takes a used refresh token as Supabase does", async () => {
    const { data } = await newBrowser().client().auth.signInAnonymously();
    const first = data.session!.refresh_token;
    const [second, ...others] = await Promise.all([first, first, first, first].map(renew));
    expect(second).not.toBe(first);
    expect(others).toEqual([second, second, second]);
    const third = await renew(second!);
    expect(await renew(first)).toBe(third);

    await setTimes({ reuse: 0 });
    try {
      expect(await renew(second!)).toBe(third);   // the one just before: the answer may have been lost
      expect(await renew(first)).toBe("refresh_token_already_used");
      expect(await renew(third)).toBe("refresh_token_not_found");   // it ended the whole sign-in
    } finally {
      await setTimes({ reuse: 10 });
    }
  });

  it("four requests at once with a session that is over all get through, in routes and before pages", async () => {
    const overdue = async () => {
      await setLife(1);
      const browser = await trySample().finally(() => setLife(3_600));
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      return browser;
    };
    const browser = await overdue();
    const before = browser.header();
    const four = [1, 2, 3, 4].map(() => copyOf(browser));
    expect((await Promise.all(four.map(homeOf))).map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    // Whichever answer the browser keeps, it goes on with it.
    for (const one of four) {
      expect(one.header()).not.toBe(before);
      expect((await homeOf(one)).status).toBe(200);
    }

    const reader = await overdue();
    const places = await Promise.all([1, 2, 3, 4].map(async () => {
      const response = await proxy(new NextRequest(`${ORIGIN}/app/home`, { headers: { cookie: reader.header() } }));
      const page = new Browser();
      for (const pair of response.headers.get("x-middleware-request-cookie")!.split("; ")) page.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
      expect(page.header()).not.toBe(reader.header());
      return as(page, () => placeOfVisitor());
    }));
    expect(places).toEqual(["/app/home", "/app/home", "/app/home", "/app/home"]);
  });

  it("a used session that is found again later is over", async () => {
    await setLife(1);
    try {
      const browser = await trySample();
      const stale = copyOf(browser);
      expect((await homeOf(browser)).status).toBe(200);
      expect((await homeOf(browser)).status).toBe(200);
      await setTimes({ reuse: 0 });
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      expect((await homeOf(stale)).status).toBe(401);
    } finally {
      await setTimes({ seconds: 3_600, reuse: 10 });
    }
  });

  it("the proxy leaves a visitor without a session alone", async () => {
    const response = await proxy(new NextRequest(`${ORIGIN}/login`));
    expect([response.cookies.getAll(), response.headers.get("cache-control")]).toEqual([[], null]);
  });

  it("leaving ends the session, also at Supabase, and works twice and with a broken cookie", async () => {
    const browser = await trySample();
    browser.set("maaya_session", seal({ uid: "from-before" }));
    const copy = new Browser();
    for (const { name, value } of browser.getAll()) copy.set(name, value);
    const go = (one: Browser) => as(one, () => leave(new Request(`${ORIGIN}/api/v1/session`, { method: "DELETE", headers: { origin: ORIGIN } }), none));
    const left = await go(browser);
    expect([left.status, left.headers.get("set-cookie")]).toEqual([204, null]);
    expect(browser.getAll().map(({ name }) => name)).toEqual(["maaya_invite"]);
    expect((await go(browser)).status).toBe(204);
    expect((await as(copy, async () => copy.client().auth.refreshSession())).error).not.toBeNull();
    const broken = newBrowser();
    broken.set("maaya_auth.0", "base64-%%%");
    expect((await go(broken)).status).toBe(204);
    expect(broken.session()).toEqual([]);
    // And the next person can start in the same browser.
    await trySample(browser, "not_a_beginner");
  });

  it("a session whose account is gone starts again instead of failing", async () => {
    const browser = newBrowser();
    await browser.client().auth.signInAnonymously();
    const { userId } = await actorOf(browser);
    await createClient(url!, secret!, { auth: { persistSession: false } }).auth.admin.deleteUser(userId);
    await trySample(browser);
  });

  it("deleting my data leaves no session, no row and no account, and nothing comes back from another device", async () => {
    const browser = await trySample();
    const { userId } = await actorOf(browser);
    const other = new Browser();
    for (const { name, value, options } of browser.jar.values()) other.set(name, value, options);
    const count = async () => Object.values(await rowsOf("http", userId)).reduce((sum, rows) => sum + rows, 0);
    const account = () => psql("http", `select count(*) from auth.users where id = '${userId}'`);
    expect([(await count()) > 0, await account()]).toEqual([true, "1"]);

    const request = new Request(`${ORIGIN}/api/v1/me`, {
      method: "DELETE", headers: { origin: ORIGIN, cookie: browser.header(), "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }),
    });
    expect((await as(browser, () => deleteMe(request, none))).status).toBe(204);
    expect(browser.getAll().filter(({ name }) => name.startsWith("maaya_auth"))).toEqual([]);
    expect([await count(), await account()]).toEqual([0, "0"]);

    // The token on the other device is still good for a while. It finds nobody, and cannot make the person again.
    expect((await actorOf(other)).userId).toBe(userId);
    expect((await homeOf(other)).status).toBe(401);
    expect((await start(other)).status).toBe(401);
    expect(other.session()).toEqual([]);
    expect([await count(), await account()]).toEqual([0, "0"]);
    // The invite stays, so both can start again.
    await trySample(browser);
  });

  it("rings after the reply without a request, and so without cookies", async () => {
    const browser = await trySample();
    const { userId } = await actorOf(browser);
    await expect(getStores().store.read({ kind: "user", userId })).rejects.toThrow("outside of a request");
    const ring = await as(browser, async () => {
      const actor = { kind: "user" as const, userId };
      await getStores().store.update(actor, (doc) => ({ doc: { ...doc, consents: { ...doc.consents, calls: { granted: true, at: doc.createdAt } } }, result: null }));
      return createCall(getDeps(), actor, { kind: "pre_workout", delaySeconds: 0 });
    });
    expect(await ringAfter(getDeps(), userId, ring.call.id, 0, async () => {})).toEqual({ rang: true, pushed: 0 });
  });

  it("limits new people, and somebody who is known still gets in", async () => {
    const browser = await trySample();
    const address = { "x-real-ip": "192.0.2.77" };
    const { rate } = getStores();
    const hit = vi.spyOn(rate, "hit").mockResolvedValue(100_000);
    const other = newBrowser();
    await other.client().auth.signInAnonymously();
    expect((await as(other, () => enter(post("/api/v1/session", { persona: "sample_beginner" }, { ...address, cookie: other.header() }), none))).status).toBe(429);
    const account = newBrowser();
    expect((await enterWith(account, (await signUp(ways, newEmail(), PASSWORD))!, address)).status).toBe(429);
    expect(account.session()).toEqual([]);
    expect((await start(browser)).status).toBe(200);
    hit.mockRestore();
  });
});
