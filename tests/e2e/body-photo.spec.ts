import { randomUUID } from "node:crypto";
import type { MeasurementsDraft } from "@/contracts/documents";
import type { ProfileView } from "@/contracts/profile";
import { expectReachable, largeText, SMALL } from "./layout";
import { type BrowserContext, expect, type Page, test } from "./test";

test.describe.configure({ timeout: 60_000 });

async function start(context: BrowserContext, persona: string): Promise<void> {
  const headers = { origin: test.info().project.use.baseURL! };
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona }, headers });
  await context.request.post("/api/v1/consents", { data: { kind: "documents", granted: true }, headers });
}
const profileOf = async (page: Page) => ((await (await page.request.get("/api/v1/profile")).json()) as ProfileView).profile;
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** Settings can also read a plan from a photo, in a part with another name. */
const part = (page: Page) => page.getByRole("region", { name: "Upload a photo of my measurements" });
const picker = (page: Page) => part(page).getByLabel("Photo or PDF");
const said = (page: Page) => part(page).getByRole("status");
async function send(page: Page) {
  await picker(page).setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await part(page).getByRole("button", { name: "Use this PDF" }).click();
}
const DONE = "Done. Please check what we filled in.";
/** The page as our server would have read it. */
const answer = (page: Page, draft: Partial<MeasurementsDraft>) => page.route("**/documents/result", (route) => route.fulfill({ json: {
  state: "done", draft: { kind: "measurements", date: null, heightCm: null, weightKg: { value: 71.7, check: false }, waistCm: null, unused: [], ...draft },
} }));

async function openBody(page: Page) {
  await start(page.context(), "fresh_start");
  await page.goto("/app/onboarding");
  await field(page, "Name").fill("Meena");
  await field(page, "Date of birth").fill("1998-05-05");
  await button(page, "All good, next").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Measurements");
}

test("setup: a photo fills the empty numbers, keeps what is typed while it is read, and marks its own", async ({ page }) => {
  await openBody(page);
  let isReady = false;
  await page.route("**/documents/result", (route) => (isReady ? route.continue() : route.fulfill({ json: { state: "reading", waitMs: 200 } })));
  await send(page);
  await expect(said(page)).toContainText("Reading your page.");
  await field(page, "Weight, in kg").fill("70");
  isReady = true;
  await expect(said(page)).toHaveText(DONE);
  await expect(field(page, "Height, in cm")).toHaveValue("168");
  await expect(field(page, "Height, in cm")).toHaveAccessibleDescription("From your photo");
  await expect(field(page, "Waist, in cm (optional)")).toHaveValue("82");
  await expect(field(page, "Weight, in kg")).toHaveValue("70");
  await expect(page.getByText("Your photo says 64.5 kg.")).toBeVisible();
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await expectReachable(page, `body at ${size.width}`);
  }

  await button(page, "Use it: 64.5 kg").click();
  await expect(field(page, "Weight, in kg")).toHaveValue("64.5");
  await expect(field(page, "Weight, in kg")).toHaveAccessibleDescription("From your photo. Is this right?");
  await button(page, "More: Height, in cm").click();
  await expect(field(page, "Height, in cm")).toHaveValue("169");
  await expect(field(page, "Height, in cm")).toHaveAccessibleDescription("");
  // Nothing is saved before the plan is accepted, and the marks are still there after a step back.
  expect(await profileOf(page)).toBeNull();
  await button(page, "All good, next").click();
  await button(page, "Back").click();
  await expect(field(page, "Weight, in kg")).toHaveAccessibleDescription("From your photo. Is this right?");
  await largeText(page);
  await expectReachable(page, "large text");
});

test("setup: a date that could not be read is asked for", async ({ page }) => {
  await openBody(page);
  await answer(page, { unused: ["date"] });
  await field(page, "Height, in cm").fill("162");
  await send(page);
  await expect(said(page)).toHaveText(`${DONE} We could not use the date on this page. Please fill it in yourself.`);
  await button(page, "All good, next").click();
  await expect(page.getByText("Choose the day, up to today.")).toBeVisible();
  await expect(field(page, "Measured on")).toBeFocused();
  await field(page, "Measured on").fill("2026-01-31");
  await button(page, "All good, next").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What Maaya does");
});

test("settings: an earlier page is added in order, and the same day is replaced only after a question", async ({ page }) => {
  await start(page.context(), "sample_beginner");
  const [first] = (await profileOf(page))!.measurements;
  const openForm = async (draft: Partial<MeasurementsDraft>) => {
    await page.unroute("**/documents/result");
    await answer(page, draft);
    await button(page, "Change: Body").click();
    await send(page);
    await expect(said(page)).toHaveText(DONE);
  };
  await page.goto("/app/settings");
  await openForm({ date: { value: "2026-01-31", check: true } });
  await expect(field(page, "Measured on")).toHaveAccessibleDescription("From your photo. Is this right?");
  expect((await profileOf(page))!.measurements).toEqual([first]);
  await button(page, "Save").click();
  await expect(page.getByText(/^Saved for 31 January 2026\. Your newest numbers are from /)).toBeVisible();
  const earlier = { date: "2026-01-31", heightCm: first!.heightCm, weightKg: 71.7 };
  expect((await profileOf(page))!.measurements).toEqual([earlier, first]);

  await openForm({ date: { value: first!.date, check: false }, weightKg: { value: 63, check: false } });
  await button(page, "Save").click();
  await expect(page.getByText(/^You already have numbers for .*: 64 kg, 162 cm\. Replace them\?$/)).toBeVisible();
  expect((await profileOf(page))!.measurements).toEqual([earlier, first]);
  await button(page, "Keep the old ones").click();
  await expect(button(page, "Save")).toBeVisible();
  await button(page, "Save").click();
  await button(page, "Replace them").click();
  await expect(page.getByText("63 kg, 162 cm")).toBeVisible();
  expect((await profileOf(page))!.measurements).toEqual([earlier, { ...first, weightKg: 63 }]);
});

test("settings: closing the file chooser keeps the sheet, the first photo asks there, and the switch follows", async ({ page }) => {
  await start(page.context(), "sample_beginner");
  await page.request.post("/api/v1/consents", { data: { kind: "documents", granted: false }, headers: { origin: test.info().project.use.baseURL! } });
  await page.goto("/app/settings");
  const toggle = page.getByLabel(/Read numbers and plans from my photos/);
  await expect(toggle).not.toBeChecked();
  await button(page, "Change: Body").click();
  const form = page.getByRole("dialog", { name: "Body" });
  await button(page, "Upload a photo of my measurements").click();
  const question = page.getByRole("dialog", { name: "Read it from a photo?" });
  await question.getByRole("button", { name: "I will type it" }).click();
  await expect(question).toBeHidden();
  await expect(form).toBeVisible();
  await button(page, "Upload a photo of my measurements").click();
  const chooser = page.waitForEvent("filechooser");
  await question.getByRole("button", { name: "Choose a photo" }).click();
  await chooser;
  await expect(question).toBeHidden();
  // What a browser does when the chooser is closed without a file.
  await picker(page).dispatchEvent("cancel", { bubbles: true });
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: "Close" }).click();
  await expect(form).toBeHidden();
  await expect(toggle).toBeChecked();
});
