import { randomUUID } from "node:crypto";
import { VOICE } from "../../playwright.config";
import { expectReachable, SMALL } from "./layout";
import { fakeSarvam } from "./sarvam";
import { expect, type Page, test } from "./test";

// The plan that Maaya makes at the end of the setup, and a call about it. This test plays the voice service.
test.use({ baseURL: VOICE.origin, launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 90_000 });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const next = (page: Page) => button(page, "All good, next").click();

test("without a plan of their own somebody sees one, talks it over, and says yes to the change", async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const headers = { origin: VOICE.origin };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers });
  const sarvam = await fakeSarvam(page);
  const read: string[] = [];
  await page.route("**/api/v1/forms/read", (route) => {
    const { page: part, words } = route.request().postDataJSON() as { page: string; words: string };
    read.push(words);
    return route.fulfill({ json: { fields: part === "times" ? { restDays: [6, 7], workoutTime: "18:00" } : { goals: ["mobility"] }, isUrgent: false } });
  });
  await page.goto("/app/onboarding");
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await next(page);
  await expect(page.getByRole("button", { name: "Upload a photo of my measurements" })).toBeInViewport();
  await button(page, "Skip to next").click();
  await button(page, "Skip").click();
  await page.getByLabel("I am new to this", { exact: true }).click();
  await page.getByRole("group", { name: "What do you have?" }).getByLabel("Mat", { exact: true }).click();
  await page.getByLabel("Get stronger", { exact: true }).click();
  await page.getByRole("group", { name: "Does anything hurt now?" }).getByLabel("Nothing", { exact: true }).click();
  await next(page);
  await page.getByRole("group", { name: "Do you have a workout plan?" }).getByLabel("No", { exact: true }).click();
  await next(page);

  await expect(heading(page)).toHaveText("Last step");
  await expect(page.getByText("Maaya speaks English with you")).toBeVisible();
  const plan = page.getByRole("region", { name: "Your workout plan" });
  await expect(plan.getByRole("listitem").first()).toBeVisible();
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await expectReachable(page, `the plan at ${size.width}`);
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await page.screenshot({ path: test.info().outputPath("plan.png"), fullPage: true });
  await button(page, "Talk to Maaya").click();
  await button(page, "Yes, call me").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  sarvam.send({ type: "server.event.transcription", role: "user", content: "I want Saturday and Sunday off." });
  sarvam.send({ type: "server.event.transcription", role: "user", content: "And train at six in the evening." });
  await expect(page.getByText("You: And train at six in the evening.")).toBeVisible();
  await button(page, "End call").click();

  await expect(page.getByRole("heading", { name: "Change your plan like this?" })).toBeVisible();
  expect(read).toEqual(Array(2).fill("I want Saturday and Sunday off. And train at six in the evening."));
  await expect(page.getByText("Rest days: Sat, Sun")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("change.png"), fullPage: true });
  await button(page, "Yes, change it").click();
  await expect(page.getByText("Your plan is changed.")).toBeVisible();
  const { profile } = await (await context.request.get("/api/v1/profile")).json();
  expect(profile).toMatchObject({ restDays: [6, 7], workoutTime: "18:00", callTime: "17:30", goals: ["mobility"] });
  await expect(plan.getByText("6:00 PM").first()).toBeVisible();
  await button(page, "Begin").click();
  await expect(page).toHaveURL(/\/app\/home/);
});
