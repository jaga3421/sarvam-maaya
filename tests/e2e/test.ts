import { type CDPSession, type Page, test as base } from "@playwright/test";

export * from "@playwright/test";

/**
 * Chrome takes `navigator.onLine` from the machine, so a lost internet connection would change what the pages show,
 * although these tests only need localhost. Here a page counts as online unless a test calls `context.setOffline(true)`.
 * That still stops the requests and fires the events, as before.
 */
export const test = base.extend({
  context: async ({ context }, run) => {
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
    await run(context);
  },
});
