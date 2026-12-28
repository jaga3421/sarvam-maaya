import { type BrowserContext, type CDPSession, expect, type Page, test as base } from "@playwright/test";

export * from "@playwright/test";

/** Set when the app runs with Supabase. See playwright.config.ts. */
export const SUPABASE = process.env.SUPABASE_TEST_URL;

/** The cookies of the session, with either store. Without them nobody is signed in. */
export const SESSION = /^maaya_(session|auth)/;

/** Without a connection the log opens on the page of the workout, and not in the chat. Only the page is told: requests still work. */
export const stayWithTheLog = (page: Page) => page.evaluate(() => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }));

/** With Supabase the browser signs in there first. A test that starts with a request of its own does the same here. */
async function signInFirst(context: BrowserContext, origin: string): Promise<void> {
  const reply = await fetch(`${SUPABASE}/auth/v1/signup`, { method: "POST", headers: { apikey: process.env.SUPABASE_TEST_PUBLISHABLE_KEY! }, body: "{}" });
  const value = `base64-${Buffer.from(await reply.text()).toString("base64url")}`;
  await context.addCookies([{ name: "maaya_auth", value, url: origin }]);
}

/**
 * Chrome takes `navigator.onLine` from the machine, so a lost internet connection would change what the pages show,
 * although these tests only need localhost. Here a page counts as online unless a test calls `context.setOffline(true)`.
 * That still stops the requests and fires the events, as before.
 */
export const test = base.extend<{ /** Without it no page starts the tour of home, which would lie over everything else. */ tour: boolean }>({
  tour: [false, { option: true }],
  context: async ({ context, baseURL, tour }, run) => {
    if (!tour) {
      await context.addInitScript(() => {
        const read = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
          return key === "maaya.tour" ? "off" : read.call(this, key);
        };
      });
    }
    const sessions = new Map<Page, CDPSession>();
    let isOffline = false;
    const countAsOnline = async (page: Page) => {
      const session = sessions.get(page) ?? (await context.newCDPSession(page));
      sessions.set(page, session);
      // Only what the page is told: it slows nothing down. The odd latency lets setup.spec.ts see that this is in use.
      await session.send("Network.overrideNetworkState", { offline: false, latency: 2_000, downloadThroughput: 1_000_000, uploadThroughput: 1_000_000 });
    };

    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      const page = await newPage();
      if (!isOffline) await countAsOnline(page);
      return page;
    };
    const setOffline = context.setOffline.bind(context);
    context.setOffline = async (offline) => {
      isOffline = offline;
      await setOffline(offline);
      // Going back online takes the override away.
      if (!offline) await Promise.all(context.pages().map(countAsOnline));
    };
    if (SUPABASE) {
      const post = context.request.post.bind(context.request);
      context.request.post = async (url, options) => {
        const { origin, pathname } = new URL(url, baseURL);
        if (pathname === "/api/v1/session") await signInFirst(context, origin);
        return post(url, options);
      };
    }
    // Whatever a test is about: no page may do something that its own policy forbids.
    const refused: string[] = [];
    context.on("console", (message) => void (/Content.Security.Policy|Permissions.policy/i.test(message.text()) && refused.push(message.text())));
    await run(context);
    expect(refused, "refused by the policy of the page").toEqual([]);
  },
});
