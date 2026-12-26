import { AsyncLocalStorage } from "node:async_hooks";
import { globSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as callback } from "@/app/auth/callback/route";
import { GET as home } from "@/app/api/v1/home/route";
import { DELETE as deleteMe } from "@/app/api/v1/me/route";
import { DELETE as leave, POST as enter } from "@/app/api/v1/session/route";
import type { HomeView } from "@/contracts/calls";
import { proxy } from "@/proxy";
import { seal } from "@/server/cookies";
import { getDeps, getStores } from "@/server/container";
import { inviteMark } from "@/server/invite";
import { getActor, ownerOfVisitor, placeOfVisitor } from "@/server/session";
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
const comeBack = (browser: Browser, query: string) =>
  as(browser, () => callback(new Request(`${ORIGIN}/auth/callback${query}`, { headers: { cookie: browser.header() } }), none));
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

/** "Try with a sample person" as the page does it. */
async function trySample(browser = newBrowser(), persona?: string): Promise<Browser> {
  expect((await start(browser, persona)).status).toBe(401);
  expect((await browser.client().auth.signInAnonymously()).error).toBeNull();
  expect((await start(browser, persona)).status).toBe(201);
  return browser;
}
/** "Continue with Google" up to the way back. */
async function askGoogle(browser: Browser): Promise<string> {
  const { data } = await browser.client().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${ORIGIN}/auth/callback`, skipBrowserRedirect: true } });
  const answer = await fetch(data.url!, { redirect: "manual" });
  return new URL(answer.headers.get("location")!).search;
}

describe.skipIf(!url || !kv)("the sign-in with Supabase", () => {
  beforeAll(() => {
    allowNetworkTo(url!);
    allowNetworkTo(kv!);
  });
  beforeEach(() => {
    setUpServer();
    for (const [name, value] of Object.entries({
      STORE: "supabase", NEXT_PUBLIC_SUPABASE_URL: url!, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key!, SUPABASE_SECRET_KEY: secret!, GOOGLE_SIGN_IN: "1",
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
    const back = await comeBack(browser, await askGoogle(browser));
    expect([back.status, back.headers.get("location")]).toEqual([303, "/login"]);
    const { userId } = await actorOf(browser);
    expect(await as(browser, () => getStores().store.read({ kind: "user", userId }))).toBeNull();
  });

  it("signs in with Google: an empty document at first, and the same one later", async () => {
    const browser = newBrowser();
    const back = await comeBack(browser, await askGoogle(browser));
    expect([back.status, back.headers.get("location")]).toEqual([303, "/app/onboarding"]);
    const { userId } = await actorOf(browser);
    const doc = (await as(browser, () => getStores().store.read({ kind: "user", userId })))!;
    expect(doc).toMatchObject({ kind: "real", profile: null, workouts: [] });
    expect(doc).not.toHaveProperty("persona");
    expect(browser.session().every(({ options }) => options?.httpOnly)).toBe(true);
    expect(browser.getAll().filter(({ name }) => name.startsWith("maaya_auth-"))).toEqual([]);
    // An account of a real person never becomes a sample.
    expect((await start(browser)).status).toBe(401);
    expect(browser.session()).toEqual([]);
  });

  it("the way back never leaves our site, and a bad code signs nobody in", async () => {
    for (const next of ["https://evil.test", "//evil.test", "/\\evil.test", "/app/lab"]) {
      const browser = newBrowser();
      const back = await comeBack(browser, `${await askGoogle(browser)}&next=${encodeURIComponent(next)}`);
      expect(back.headers.get("location"), next).toBe("/app/onboarding");
    }
    const browser = newBrowser();
    const stolen = await askGoogle(newBrowser());
    for (const query of ["", "?code=", "?error=access_denied&error_description=private", "?code=made-up", stolen]) {
      expect((await comeBack(browser, query)).headers.get("location"), query).toBe("/login?problem=sign-in");
      expect(browser.session()).toEqual([]);
    }
    expect(JSON.stringify(lines())).not.toMatch(/private|evil|made-up/);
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
    const google = newBrowser();
    expect((await comeBack(google, await askGoogle(google))).headers.get("location")).toBe("/login?problem=limit");
    expect((await start(browser)).status).toBe(200);
    hit.mockRestore();
  });
});
