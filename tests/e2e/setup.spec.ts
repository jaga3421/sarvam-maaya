import { expect, type Page, test } from "./test";

test("a page is online unless the test says otherwise, whatever the machine is", async ({ page, context }) => {
  const isOnline = (target: Page) => target.evaluate(() => navigator.onLine);
  // Chrome tells a page this slow time only when our setup is in use, and not the state of the machine.
  const isOurs = (target: Page) => target.evaluate(() => (navigator as unknown as { connection: { rtt: number } }).connection.rtt > 1_500);
  await page.goto("/login");
  expect([await isOnline(page), await isOurs(page)]).toEqual([true, true]);
  await context.setOffline(true);
  expect(await isOnline(page)).toBe(false);
  expect(await page.evaluate(() => fetch("/login").then(() => "arrived", () => "failed"))).toBe("failed");
  await context.setOffline(false);
  expect([await isOnline(page), await isOurs(page)]).toEqual([true, true]);
  const second = await context.newPage();
  await second.goto("/login");
  expect([await isOnline(second), await isOurs(second)]).toEqual([true, true]);
});
