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
  const pages = await hears(page, { displayName: "Asha", bornOn: "1998-05-05" });
  expect(await microphones.opened()).toBe(0);
  await mic(page).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Asha", { timeout: 20_000 });
  await expect(page.getByLabel("Date of birth")).toHaveValue("1998-05-05");
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await settled(page);
    await expect(page.getByRole("button", { name: "All good, next" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `panel at ${size.width}`).toBe(true);
  }
  await largeText(page);
  await page.setViewportSize(SMALL[1]!);
  await expect(page.getByRole("button", { name: "Done", exact: true })).toBeInViewport({ ratio: 0.98 });
  await page.getByRole("button", { name: "Done", exact: true }).click();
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

test("the panel says what is missing, and leads on only when it has everything", async ({ page }) => {
  const panel = page.getByRole("region", { name: "Voice input" });
  const onward = page.getByRole("button", { name: "All good, next" });
  const need = (name: string, how: string) => expect(panel.getByRole("listitem").filter({ hasText: name })).toHaveText(`${name}: ${how}`, { timeout: 20_000 });
  const shot = async (name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/voice-${name}.png` });
  await shot("before");
  await hears(page, { displayName: "Asha" });
  await mic(page).click();
  await need("Name", "done");
  await need("Date of birth", "still to say");
  await expect(panel.getByText("Now tell me when you were born: day, month and year.").last()).toBeVisible();
  await expect(onward).toHaveCount(0);
  await shot("half");
  await hears(page, { displayName: "Asha", bornOn: "1998-05-05" });
  await need("Date of birth", "done");
  await expect(onward).toHaveCount(1);
  await shot("full");
  await onward.click();
  await expect(heading(page)).toHaveText("Measurements");
  await expect.poll(() => microphones.on()).toBe(0);
  await expect(panel.getByRole("listitem")).toHaveText(["Height: still to say", "Weight: still to say"]);
});

test("the training and the times can be told", async ({ page }) => {
  await page.getByLabel("Name", { exact: true }).fill("Asha");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await next(page);
  await expect(heading(page)).toHaveText("Measurements");
  await page.getByRole("button", { name: "Skip to next" }).click();
  await expect(heading(page)).toHaveText("What Maaya does");
  for (let card = 1; card < 4; card++) {
    await expect(page.getByRole("status").filter({ hasText: "Card" })).toHaveText(`Card ${card} of 4`);
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Let’s start" }).click();

  await expect(heading(page)).toHaveText("About your training");
  const inGroup = (group: string, name: string) => page.getByRole("group", { name: group }).getByLabel(name, { exact: true });
  let pages = await hears(page, {
    language: { code: "ta", mix: true }, experience: "returning", equipment: ["mat", "dumbbells"], loadKg: 3, goals: ["stamina"], food: "egg", hurts: ["knee"],
  });
  await mic(page).click();
  // The words come some seconds later, all at once.
  await expect(page.getByLabel("I used to train", { exact: true })).toBeChecked({ timeout: 20_000 });
  await expect(page.getByLabel("Which language do you want?")).toHaveValue("ta");
  await expect(page.getByLabel("Mix with English")).toBeChecked();
  await expect(inGroup("What do you have?", "Mat")).toBeChecked();
  await expect(inGroup("What do you have?", "Dumbbells")).toBeChecked();
  // This field opens only with the dumbbells.
  await expect(page.getByLabel("Weight in each hand, in kg", { exact: true })).toHaveValue("3");
  await expect(page.getByLabel("More stamina Main goal")).toBeChecked();
  await expect(inGroup("What do you eat? (optional)", "Eggs too")).toBeChecked();
  await expect(inGroup("Does anything hurt now?", "Knee")).toBeChecked();
  expect(new Set(pages)).toEqual(new Set(["training"]));
  await next(page);

  await expect(heading(page)).toHaveText("Set your times");
  await expect.poll(() => microphones.on()).toBe(0);
  pages = await hears(page, { workoutTime: "07:30", callAfterMinutes: 90, restDays: [6, 7], handsFree: true, hasPlan: false });
  await mic(page).click();
  await expect(page.getByLabel("When do you work out?")).toHaveValue("07:30", { timeout: 20_000 });
  // Nobody has told it, so it follows.
  await expect(page.getByLabel("When should Maaya call you before it?")).toHaveValue("07:00");
  await expect(inGroup("When should she call after it?", "1½ hours")).toBeChecked();
  await expect(inGroup("Which days do you rest?", "Sat")).toBeChecked();
  await expect(inGroup("Which days do you rest?", "Sun")).toBeChecked();
  await expect(inGroup("Do you want voice help during the workout?", "Yes")).toBeChecked();
  await expect(inGroup("Do you have a workout plan?", "No")).toBeChecked();
  expect(new Set(pages)).toEqual(new Set(["times"]));
  await next(page);
  await expect(heading(page)).toHaveText("Last step");
  await expect.poll(() => microphones.on()).toBe(0);
  const { profile } = await (await page.context().request.get("/api/v1/profile")).json();
  expect(profile).toMatchObject({
    language: { code: "ta", mix: true }, experience: "returning", equipment: ["mat", "dumbbells"], loadKg: 3, goals: ["stamina"], food: "egg",
    workoutTime: "07:30", callTime: "07:00", callAfterMinutes: 90, restDays: [6, 7], handsFree: true, injuries: [{ area: "knee", cleared: false }],
  });
});

test("what is typed while talking stays", async ({ page }) => {
  await page.route("**/api/v1/forms/hear**", async (route) => {
    await page.getByLabel("Name", { exact: true }).fill("Aisha");
    await route.fulfill({ json: { words: "some words" } });
  });
  await page.route("**/api/v1/forms/read", (route) => route.fulfill({ json: { fields: { displayName: "Asha", bornOn: "1998-05-05" }, isUrgent: false } satisfies FormReply }));
  await mic(page).click();
  await expect(page.getByLabel("Date of birth")).toHaveValue("1998-05-05", { timeout: 20_000 });
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Aisha");
  await expect(page.getByRole("status").filter({ hasText: "Filled in: date of birth. I kept what you typed." })).toBeAttached();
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
