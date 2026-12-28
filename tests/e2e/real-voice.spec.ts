import { randomUUID } from "node:crypto";
import { MIC, put, REAL } from "./mic";
import { expect, type Page, test } from "./test";

// The setup, told to the real Sarvam: Bulbul speaks, Saaras hears, 105B fills in the form. `E2E_REAL=1 pnpm test:e2e real-voice.spec`.
test.use({ launchOptions: { args: MIC } });
test.describe.configure({ timeout: 120_000 });
test.skip(!REAL, "Only with the real Sarvam.");

const next = (page: Page) => page.getByRole("button", { name: "All good, next" }).click();
async function tell(page: Page, words: string) {
  await put(words);
  await page.getByRole("button", { name: "Use your voice" }).click();
}
const inGroup = (page: Page, group: string, name: string) => page.getByRole("group", { name: group }).getByLabel(name, { exact: true });
const LATE = { timeout: 30_000 };

test("somebody new tells Maaya everything", async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers });
  await page.goto("/app/onboarding");

  await tell(page, "My name is Meena. I was born on the fifth of May 1998, and I live in Chennai.");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(/^M(ee|i)na$/, LATE);
  await expect(page.getByLabel("Date of birth")).toHaveValue("1998-05-05", LATE);
  await expect(page.getByLabel("Where do you live? (optional)")).toHaveValue("Chennai", LATE);
  await next(page);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Measurements");
  await tell(page, "I am 162 centimetres tall and my weight is 60 kilos.");
  await expect(page.getByLabel("Height, in cm", { exact: true })).toHaveValue("162", LATE);
  await expect(page.getByLabel("Weight, in kg", { exact: true })).toHaveValue("60", LATE);
  await next(page);

  for (let card = 1; card < 4; card++) {
    await expect(page.getByRole("status").filter({ hasText: "Card" })).toHaveText(`Card ${card} of 4`);
    await page.getByRole("button", { name: "Next card" }).click();
  }
  await page.getByRole("button", { name: "Let’s start" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("About your training");
  await tell(page, "I am new to this. I have a mat and dumbbells, three kilos in each hand. I want to get stronger, and nothing hurts.");
  await expect(page.getByLabel("I am new to this", { exact: true })).toBeChecked(LATE);
  await expect(inGroup(page, "What do you have?", "Mat")).toBeChecked(LATE);
  await expect(inGroup(page, "What do you have?", "Dumbbells")).toBeChecked(LATE);
  await expect(page.getByLabel("Weight in each hand, in kg", { exact: true })).toHaveValue("3", LATE);
  await expect(inGroup(page, "Does anything hurt now?", "Nothing")).toBeChecked(LATE);
  await next(page);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set your times");
  await tell(page, "I work out at 7 30 in the morning. Saturday and Sunday are my rest days.");
  await expect(page.getByLabel("When do you work out?")).toHaveValue("07:30", LATE);
  await next(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Last step");
});

test("a picture of a plan on paper becomes the plan of Asha", async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const send = (path: string, data: unknown) => context.request.post(`/api/v1${path}`, { data, headers: { origin: baseURL! } });
  await send("/invite", { code: "test-invite" });
  await send("/session", { persona: "sample_beginner" });
  await send("/consents", { kind: "documents", granted: true });
  // An invented plan, drawn by the browser.
  const paper = await context.newPage();
  await paper.setContent("<body style='font:34px Georgia;padding:40px;width:640px'><h2>My plan</h2><h3>Day 1</h3><p>Push-ups 3 x 8</p><p>Plank 2 x 30 seconds</p><h3>Day 2</h3><p>Squats 3 x 12</p><p>Glute bridge 2 x 10</p></body>");
  const picture = await paper.screenshot({ type: "png" });
  await paper.close();

  await page.goto("/app/settings");
  await expect(page.getByRole("button", { name: /from a photo$/ })).toBeEnabled();
  await page.getByLabel("Photo or PDF").setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: picture });
  await page.getByRole("button", { name: /^Use this (photo|picture)$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check your plan" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByLabel("Push-up, reps", { exact: true })).toHaveValue("8");
  await expect(page.getByLabel("Plank, seconds", { exact: true })).toHaveValue("30");
  await expect(page.getByLabel("Squat, reps", { exact: true })).toHaveValue("12");
  await page.getByRole("button", { name: "Use this plan", exact: true }).click();
  await expect(page.getByText("You use your own plan.")).toBeVisible({ timeout: 15_000 });
});
