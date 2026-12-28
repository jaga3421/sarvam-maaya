import { randomUUID } from "node:crypto";
import type { FormFields, FormReply } from "@/contracts/forms";
import { expectReachable, largeText, settled, SMALL } from "./layout";
import { watchMicrophones } from "./sarvam";
import { expect, type Page, test } from "./test";

// Chrome plays a beep as the microphone, so nobody's voice is recorded. The words are made up here.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 60_000 });

let microphones: Awaited<ReturnType<typeof watchMicrophones>>;
test.beforeEach(async ({ context, page, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers });
  microphones = await watchMicrophones(page);
  await page.goto("/app/onboarding");
});

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const mic = (page: Page) => page.getByRole("button", { name: "Use your voice" });
const next = (page: Page) => page.getByRole("button", { name: "All good, next" }).click();
/** What the server makes of the words. It stays the same until the next call. */
async function hears(page: Page, fields: FormFields, isUrgent = false) {
  const pages: string[] = [];
  await page.unroute("**/api/v1/forms/**");
  await page.route("**/api/v1/forms/**", (route) => {
    if (route.request().url().includes("/hear")) return route.fulfill({ json: { words: "some words" } });
    pages.push(route.request().postDataJSON().page);
    return route.fulfill({ json: { fields, isUrgent } satisfies FormReply });
  });
  return pages;
}

test("the first two pages can be told", async ({ page }) => {
  const pages = await hears(page, { displayName: "Asha", bornOn: "1998-05-05", place: "Chennai" });
  expect(await microphones.opened()).toBe(0);
  await mic(page).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Asha", { timeout: 20_000 });
  await expect(page.getByLabel("Date of birth")).toHaveValue("1998-05-05");
  await expect(page.getByLabel("Where do you live? (optional)")).toHaveValue("Chennai");
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await settled(page);
    await expect(page.getByRole("button", { name: "All good, next" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `panel at ${size.width}`).toBe(true);
  }
  await largeText(page);
  await page.setViewportSize(SMALL[1]!);
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeInViewport({ ratio: 0.98 });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(() => microphones.on()).toBe(0);
  expect(new Set(pages)).toEqual(new Set(["about"]));
  await next(page);

  await expect(heading(page)).toHaveText("Measurements");
  await hears(page, { heightCm: 162.6, weightKg: 60, units: { height: "ft" } });
  await mic(page).click();
  await expect(page.getByLabel("Feet", { exact: true })).toHaveValue("5", { timeout: 20_000 });
  await expect(page.getByLabel("Inches", { exact: true })).toHaveValue("4");
  await expect(page.getByLabel("Weight, in kg", { exact: true })).toHaveValue("60");
  // The next page has no microphone, and going there turns it off.
  await next(page);
  await expect(heading(page)).toHaveText("What Maaya does");
  await expect.poll(() => microphones.on()).toBe(0);
  await expect(mic(page)).toHaveCount(0);
});

test("what is typed while talking stays", async ({ page }) => {
  await page.route("**/api/v1/forms/hear**", async (route) => {
    await page.getByLabel("Name", { exact: true }).fill("Aisha");
    await route.fulfill({ json: { words: "some words" } });
  });
  await page.route("**/api/v1/forms/read", (route) => route.fulfill({ json: { fields: { displayName: "Asha", place: "Chennai" }, isUrgent: false } satisfies FormReply }));
  await mic(page).click();
  await expect(page.getByLabel("Where do you live? (optional)")).toHaveValue("Chennai", { timeout: 20_000 });
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Aisha");
  await expect(page.getByRole("status").filter({ hasText: "Filled in: place. I kept what you typed." })).toBeAttached();
});

test("words such as chest pain bring the advice, and Close leads back to the form", async ({ page }) => {
  await page.getByLabel("Name", { exact: true }).fill("Asha");
  await hears(page, {}, true);
  await mic(page).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeHidden({ timeout: 20_000 });
  await expect.poll(() => microphones.on()).toBe(0);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(heading(page)).toHaveText("About you");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Asha");
});

test("without a microphone everything can be typed", async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await mic(page).click();
  await expect(page.getByText("Microphone is off. You can type it.").first()).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Asha");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await page.setViewportSize(SMALL[0]!);
  await largeText(page);
  await expectReachable(page, "after a refusal");
  await next(page);
  await expect(heading(page)).toHaveText("Measurements");
});
