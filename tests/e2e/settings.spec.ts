import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import type { CallCard, HomeView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";
import { expectColumn, expectReachable, expectSheetFits, largeText, settled, SMALL, WINDOWS } from "./layout";

test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
async function send(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
}
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const homeOf = (page: Page) => read<HomeView>(page, "/home");
const profileOf = async (page: Page) => (await read<ProfileView>(page, "/profile")).profile!;
const typesOf = async (page: Page) => {
  const { next, upcoming } = await homeOf(page);
  return [next!, ...upcoming].map(({ type }) => type);
};
const movesOf = async (page: Page) => {
  const { next, upcoming } = await homeOf(page);
  return [next!, ...upcoming].flatMap(({ moves }) => moves.map(({ name }) => name));
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const sheet = (page: Page) => page.getByRole("dialog");
const change = (page: Page, part: string) => button(page, `Change: ${part}`).click();
const save = (page: Page) => sheet(page).getByRole("button", { name: "Save" }).click();
async function shot(page: Page, name: string, fullPage = false) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/settings-${name}-${page.viewportSize()!.width}.png`, fullPage });
}
async function open(page: Page, { calls = false } = {}) {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  if (calls) await send(page, "/consents", { kind: "calls", granted: true });
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { name: "Training" })).toBeVisible();
}

test("home leads to settings and back, and a stranger goes to the sign-in page", async ({ page }) => {
  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/login/);
  await open(page);
  await shot(page, "page", true);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(heading(page, "Settings")).toBeVisible();
  await expect(page.getByText("Powered by Sarvam AI.")).toBeVisible();
});

test("without dumbbells the next resistance day changes, and the page says why where the person looks", async ({ page }) => {
  // On a small phone the message stands below the part that was changed, and was out of sight.
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page);
  // The sample person has such a day on most days of the week only, so one is chosen.
  await send(page, `/workouts/${(await homeOf(page)).upcoming.at(-1)!.id}/type`, { type: "resistance" });
  expect(await typesOf(page)).toContain("resistance");
  await change(page, "What you have");
  await shot(page, "sheet");
  await sheet(page).getByLabel("Dumbbells", { exact: true }).uncheck();
  await save(page);
  await expect(sheet(page)).toBeHidden();
  const news = page.getByRole("status").filter({ hasText: /^Your plan is updated\. Next workout: body strength, .* For weights you need dumbbells, a band, filled bottles or a gym\./ });
  await expect(news).toBeInViewport({ ratio: 1 });
  // It is still there after the browser has put the page back where it was before the sheet.
  await page.waitForTimeout(600);
  await expect(news).toBeInViewport({ ratio: 1 });
  await shot(page, "updated");
  expect(await typesOf(page)).not.toContain("resistance");
  const profile = await profileOf(page);
  expect(profile.equipment).toEqual(["mat"]);
  expect(profile).not.toHaveProperty("loadKg");
});

test("a wrong answer stays in the sheet, and a failed save can be tried again", async ({ page }) => {
  await open(page);
  await change(page, "About me");
  const name = sheet(page).getByLabel("Your name");
  await name.fill("");
  await save(page);
  await expect(name).toBeFocused();
  await expect(sheet(page).getByText("Enter your name, up to 40 characters.")).toBeVisible();
  await name.fill("Meera");
  await page.route("**/api/v1/profile", (route) => (route.request().method() === "PUT" ? route.abort() : route.continue()));
  await save(page);
  await expect(sheet(page).getByText("We could not connect.")).toBeVisible();
  await page.unroute("**/api/v1/profile");
  await save(page);
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText("Meera")).toBeVisible();
  await expect(button(page, "Change: About me")).toBeFocused();
  expect((await profileOf(page)).displayName).toBe("Meera");
});

test("new times move the plan, and a new weight is added to the old one", async ({ page }) => {
  await open(page);
  await change(page, "Times");
  await sheet(page).getByLabel("Workout time").fill("06:30");
  await save(page);
  await expect(page.getByText(/Workout at 6:30 AM/)).toBeVisible();
  expect((await homeOf(page)).upcoming.at(-1)!.when).toContain("6:30 AM");
  await change(page, "Body");
  await sheet(page).getByLabel("Weight, in kg", { exact: true }).fill("63.5");
  await save(page);
  await expect(page.getByText("63.5 kg, 162 cm")).toBeVisible();
  expect((await profileOf(page)).measurements.map(({ weightKg }) => weightKg)).toEqual([64, 63.5]);
});

test("each newer fact can be seen and changed", async ({ page }) => {
  await open(page);
  await change(page, "About me");
  const born = sheet(page).getByLabel("Date of birth");
  await born.fill("2020-01-01");
  await save(page);
  await expect(sheet(page).getByText("Maaya is only for people who are 18 or older.")).toBeVisible();
  await expect(born).toBeFocused();
  await born.fill("1990-02-03");
  await sheet(page).getByLabel("Where do you live? (optional)").fill("Chennai");
  await save(page);
  await expect(page.getByText("Date of birth: 3 February 1990")).toBeVisible();
  await expect(page.getByText("Place: Chennai")).toBeVisible();

  const { measurements } = await profileOf(page);
  await change(page, "Body");
  await sheet(page).getByLabel("lb", { exact: true }).click();
  await save(page);
  await expect(page.getByText("141 lb, 162 cm")).toBeVisible();
  expect((await profileOf(page)).measurements).toEqual(measurements);

  await change(page, "Times");
  await sheet(page).getByLabel("2 hours", { exact: true }).click();
  await sheet(page).getByRole("group", { name: "Do you want voice help during the workout?" }).getByLabel("Yes").click();
  await save(page);
  await expect(page.getByText("Call after: 2 hours from the start")).toBeVisible();
  await expect(page.getByText("Voice help: yes")).toBeVisible();
  expect(await profileOf(page)).toMatchObject({ bornOn: "1990-02-03", place: "Chennai", callAfterMinutes: 120, handsFree: true });
});

test("one training day leaves one workout a week", async ({ page }) => {
  await open(page);
  await change(page, "Times");
  const days = sheet(page).getByRole("group", { name: "Rest days" });
  // A person taps the chip. The box in it is not visible.
  for (const chip of await days.locator("label").all()) {
    const box = chip.getByRole("checkbox");
    const rest = (await box.getAttribute("value")) !== "6";
    if ((await box.isChecked()) !== rest) await chip.click();
    await expect(box).toBeChecked({ checked: rest });
  }
  await expect(sheet(page).getByText("You train on one day, so this is 1.")).toBeVisible();
  await sheet(page).getByLabel("Workouts each week", { exact: true }).fill("2");
  await save(page);
  await expect(sheet(page).getByText("You train on one day, so enter 1.")).toBeVisible();
});

test("a link can lead to the times", async ({ page }) => {
  await open(page);
  await page.goto("/app/home");
  await page.goto("/app/settings#times");
  await expect(button(page, "Change: Times")).toBeFocused();
  await expect(button(page, "Change: Times")).toBeInViewport({ ratio: 1 });
});

test("an injury takes its moves out, and feeling fine brings them back", async ({ page }) => {
  await open(page);
  expect(await movesOf(page)).toContain("Squat");
  await button(page, "Add").click();
  await sheet(page).getByRole("radio", { name: "Knee" }).check();
  await sheet(page).getByRole("radio", { name: "No", exact: true }).check();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Take care of it")).toBeVisible();
  await expect(page.getByText("I have taken out the moves that load your knee.")).toBeVisible();
  await button(page, "Okay").click();
  await expect(button(page, "Knee: it feels fine now")).toBeVisible();
  expect(await movesOf(page)).not.toContain("Squat");
  await button(page, "Knee: it feels fine now").click();
  await expect(page.getByText(/^Your plan is updated\./)).toBeVisible();
  await expect(page.getByText("Nothing hurts right now.")).toBeVisible();
  expect(await movesOf(page)).toContain("Squat");
  expect((await profileOf(page)).injuries).toMatchObject([{ area: "knee", cleared: true }]);
});

test("urgent pain told here shows the number, also without a connection, and starts the rest", async ({ page }) => {
  await open(page);
  let isCut = true;
  await page.route(/\/(pain|decision)$/, (route) => (isCut ? route.abort() : route.continue()));
  await button(page, "Add").click();
  await sheet(page).getByRole("radio", { name: "Yes" }).check();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Get help now")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call 112" })).toHaveAttribute("href", "tel:112");
  await expect(page.getByText("Your report is not saved yet")).toBeVisible();
  isCut = false;
  await expect.poll(async () => (await homeOf(page)).restUntil, { timeout: 20_000 }).toMatch(/^tomorrow at /);
  await button(page, "Close").click();
  await expect(heading(page, "Settings")).toBeVisible();
});

test("urgent pain with no workout to stop is not lost when the page closes before it could be sent", async ({ page, context }) => {
  await open(page);
  await page.route("**/api/v1/home", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), next: null, upcoming: [] } });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Training" })).toBeVisible();
  await page.route("**/pain", (route) => route.abort());
  await button(page, "Add").click();
  await sheet(page).getByRole("radio", { name: "Knee" }).check();
  await sheet(page).getByRole("radio", { name: "Yes" }).check();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Get help now")).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).toContain("knee");
  expect(stored).not.toMatch(/urgent/i);
  await page.close();
  const next = await context.newPage();
  await next.goto("/app/home");
  await expect.poll(async () => (await profileOf(next)).injuries).toMatchObject([{ area: "knee", cleared: false }]);
  await expect.poll(() => next.evaluate(() => localStorage.getItem("maaya.reports"))).toBeNull();
});

test("without consent the planned calls go, and home offers it again", async ({ page }) => {
  await open(page, { calls: true });
  const consent = page.getByRole("switch", { name: "Maaya may call me" });
  await expect(consent).toBeChecked();
  await consent.click();
  await expect(consent).not.toBeChecked();
  await expect(page.getByText("Maaya will not call. You can still read the short version.")).toBeVisible();
  expect(await homeOf(page)).toMatchObject({ callsConsent: false, activeCall: null });
  await consent.click();
  await expect(sheet(page).getByRole("heading", { name: "Let Maaya call you?" })).toBeVisible();
  await sheet(page).getByRole("button", { name: "Not now" }).click();
  await expect(consent).not.toBeChecked();
  await page.goto("/app/home");
  await expect(button(page, "Turn on")).toBeVisible();
});

test("taking the calls back counts while something else is being saved, and stays after it", async ({ page }) => {
  await open(page, { calls: true });
  await button(page, "Add").click();
  await sheet(page).getByRole("radio", { name: "Knee" }).check();
  await sheet(page).getByRole("radio", { name: "No", exact: true }).check();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await button(page, "Okay").click();
  let isSaved = false;
  await page.route("**/api/v1/profile", async (route) => {
    if (route.request().method() === "GET") return route.continue();
    const response = await route.fetch();
    await page.waitForTimeout(3_000);
    isSaved = true;
    await route.fulfill({ response });
  });
  await button(page, "Knee: it feels fine now").click();
  const consent = page.getByRole("switch", { name: "Maaya may call me" });
  await consent.click();
  await expect(consent).not.toBeChecked();
  expect(isSaved).toBe(false);
  expect(await homeOf(page)).toMatchObject({ callsConsent: false });
  await expect(page.getByText("Nothing hurts right now.")).toBeVisible();
  await expect(consent).not.toBeChecked();
});

test("a saved yes to calls shows, also when the page cannot be read again, and can be taken back", async ({ page }) => {
  await open(page);
  let failed = 0;
  await page.route(/\/api\/v1\/(profile|home)$/, (route) => { failed++; return route.abort(); });
  const consent = page.getByRole("switch", { name: "Maaya may call me" });
  await consent.click();
  await sheet(page).getByRole("button", { name: "Yes, call me" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect.poll(() => failed).toBeGreaterThan(0);
  await expect(consent).toBeChecked();
  expect(await homeOf(page)).toMatchObject({ callsConsent: true });
  await consent.click();
  await expect(consent).not.toBeChecked();
  expect(await homeOf(page)).toMatchObject({ callsConsent: false });
});

test("a switch that could not be saved stays where it was and says so", async ({ page }) => {
  await open(page, { calls: true });
  await page.route("**/consents", (route) => route.abort());
  const consent = page.getByRole("switch", { name: "Maaya may call me" });
  await consent.click();
  await expect(page.getByText("We could not connect.")).toBeVisible();
  await expect(consent).toBeChecked();
});

test("the browser's offer to install becomes a button, once", async ({ page }) => {
  await open(page);
  await expect(button(page, "Install Maaya")).toHaveCount(0);
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, { prompt: async () => {
      document.title = "asked";
      return { outcome: "dismissed" };
    } });
    window.dispatchEvent(event);
  });
  await button(page, "Install Maaya").click();
  await expect(page).toHaveTitle("asked");
  await expect(button(page, "Install Maaya")).toHaveCount(0);
});

test("switching the person signs out and leaves nothing of the old one but the mark to drop what comes late", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("maaya.workout.x", "{}"));
  await button(page, "Switch person").click();
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("maaya.")))).toEqual(["maaya.leftovers"]);
  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/login/);
});

for (const size of [...WINDOWS, ...SMALL]) test(`settings can be read and reached at ${size.width} x ${size.height}`, async ({ page }) => {
  await page.setViewportSize(size);
  await open(page);
  // The row of an injury has the longest button.
  await send(page, "/pain", { area: "shoulder", urgent: false, source: "setup" });
  await page.reload();
  await expect(page.getByRole("button", { name: /it feels fine now$/ })).toBeVisible();
  if (SMALL.includes(size)) await largeText(page);
  else await expectColumn(page, "settings");
  await expectReachable(page, "settings");
});

test.describe("delete my data", () => {
  const question = (page: Page) => page.getByRole("dialog", { name: "Delete everything?" });
  const word = (page: Page) => question(page).getByLabel("Type DELETE to confirm");
  const erase = (page: Page) => question(page).getByRole("button", { name: "Delete everything" }).click();
  const isThere = async (page: Page) => (await page.context().request.get("/api/v1/profile")).status() === 200;
  const mine = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("maaya.")));

  test("asks for the word, then nothing is left on the server or the phone", async ({ page }) => {
    await open(page);
    await page.evaluate(() => localStorage.setItem("maaya.workout.x", "{}"));
    await button(page, "Delete my data").click();
    await expect(question(page)).toContainText("It cannot be undone.");
    await shot(page, "delete");
    for (const text of ["", "delete"]) {
      await word(page).fill(text);
      await erase(page);
      await expect(question(page).getByText("Type DELETE in capital letters.")).toBeVisible();
      await expect(word(page)).toBeFocused();
    }
    await question(page).getByRole("button", { name: "Keep my data" }).click();
    await expect(question(page)).toBeHidden();
    expect(await isThere(page)).toBe(true);

    await button(page, "Delete my data").click();
    await word(page).fill("DELETE");
    await erase(page);
    await expect(page).toHaveURL(/\/login\?deleted/);
    await expect(page.getByText("Your data is deleted.")).toBeVisible();
    await shot(page, "deleted");
    expect(await isThere(page)).toBe(false);
    expect(await mine(page)).toEqual(["maaya.leftovers"]);
    // The invite stays, so a new start is one tap away.
    await expect(heading(page, "Who do you want to be?")).toBeVisible();
  });

  test("is refused during a call, and says so", async ({ page }) => {
    await open(page, { calls: true });
    await button(page, "Delete my data").click();
    await word(page).fill("DELETE");
    const post = (path: string, data: unknown) => page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
    const { call } = await (await post("/calls", { kind: "pre_workout", delaySeconds: 0 })).json();
    // It rings only after that answer, and nobody can take a call before.
    await expect.poll(async () => (await homeOf(page)).activeCall?.state).toBe("ringing");
    expect((await post(`/calls/${call.id}/answer`, { mic: "denied" })).ok()).toBe(true);
    await erase(page);
    await expect(question(page).getByText("You are in a call. End it first.")).toBeVisible();
    expect(await isThere(page)).toBe(true);
  });

  test("without a connection it says so, and a second try works also when the first one had done it", async ({ page }) => {
    await open(page);
    await button(page, "Delete my data").click();
    await word(page).fill("DELETE");
    await page.route("**/api/v1/me", (route) => route.abort());
    await erase(page);
    await expect(question(page).getByText("We could not connect. Check your internet and try again.")).toBeVisible();
    expect(await isThere(page)).toBe(true);
    // The request arrives, and only its answer gets lost.
    await page.unroute("**/api/v1/me");
    await page.route("**/api/v1/me", async (route) => {
      await route.fetch();
      await route.abort();
    }, { times: 1 });
    await erase(page);
    await expect(question(page).getByText("We could not connect.")).toBeVisible();
    await erase(page);
    await expect(page.getByText("Your data is deleted.")).toBeVisible();
  });

  test("does not delete somebody who signed in meanwhile in another tab", async ({ page }) => {
    await open(page);
    await button(page, "Delete my data").click();
    await word(page).fill("DELETE");
    await send(page, "/session", { persona: "sample_beginner" });
    await erase(page);
    await expect(question(page).getByText("Somebody else is signed in on this device now. Nothing was deleted.")).toBeVisible();
    expect(await isThere(page)).toBe(true);
  });
});

for (const size of SMALL) test(`the goals fit into their sheet with text of twice the size at ${size.width} x ${size.height}`, async ({ page }) => {
  await page.setViewportSize(size);
  await open(page);
  await largeText(page);
  await change(page, "Goals");
  await expect(sheet(page).getByText("Main goal")).toBeVisible();
  for (const goal of ["Get stronger", "More stamina", "Move more freely", "Build a habit"]) {
    const box = sheet(page).getByRole("checkbox", { name: goal });
    if (!(await box.isChecked())) await box.check();
  }
  await settled(page);
  await shot(page, "goals-large");
  const tooWide = await sheet(page).evaluate((dialog) => [...dialog.querySelectorAll("label")]
    .filter((label) => label.getBoundingClientRect().right > innerWidth).map((label) => label.textContent));
  expect(tooWide).toEqual([]);
  expect(await sheet(page).evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
});

/** A sheet of any page. Closes it again, because the next one is behind it. */
async function measure(page: Page, name: string) {
  const where = `${name} at ${page.viewportSize()!.width}`;
  await expectSheetFits(page, where);
  await shot(page, `large-${name}`);
  await sheet(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet(page)).toBeHidden();
}
const go = async (page: Page, path: string) => {
  await page.goto(path);
  await largeText(page);
};

for (const size of SMALL) test(`every sheet of settings and home fits with text of twice the size at ${size.width} x ${size.height}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(size);
  await open(page);
  const plan = await page.context().request.put("/api/v1/plan", { data: { days: [{ items: [{ exerciseId: "squat", sets: 3, reps: 10 }] }] }, headers: origin() });
  expect(plan.ok(), await plan.text()).toBe(true);
  await go(page, "/app/settings");
  for (const part of ["About me", "Body", "Food", "How much you train", "What you have", "Goals", "Times"]) {
    await change(page, part);
    await measure(page, part.toLowerCase().replaceAll(" ", "-"));
  }
  await button(page, "Add").click();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await measure(page, "pain");
  await button(page, "Read my plan from a photo").click();
  await measure(page, "photo");
  await button(page, "Go back to Maaya’s plan").click();
  await measure(page, "own-plan");
  await page.getByRole("switch", { name: "Maaya may call me" }).click();
  await measure(page, "calls");
  await button(page, "Delete my data").click();
  await shot(page, "large-delete");
  await sheet(page).getByRole("button", { name: "Delete everything" }).click();
  await measure(page, "delete-all");

  await send(page, "/consents", { kind: "calls", granted: true });
  await go(page, "/app/home");
  await button(page, "Reschedule").click();
  await measure(page, "change-time");
  await button(page, "Skip").click();
  await measure(page, "skip");
});

for (const size of SMALL) test(`every sheet of a workout, the log and a call fits with text of twice the size at ${size.width} x ${size.height}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(size);
  await open(page, { calls: true });
  const { next } = await homeOf(page);
  // Late in the evening the sample person's workout is already tomorrow's.
  if (!next!.when.startsWith("today")) await send(page, `/workouts/${next!.id}/decision`, { action: "move", to: { inMinutes: 5 } });
  const { call } = (await (await page.context().request.post("/api/v1/calls", { data: { kind: "pre_workout", delaySeconds: 0 }, headers: origin() })).json()) as { call: CallCard };
  await expect.poll(async () => (await homeOf(page)).activeCall?.state).toBe("ringing");
  await go(page, `/app/live?call=${call.id}`);
  await button(page, "Answer").click();
  await button(page, "Later today").click({ timeout: 30_000 });
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await measure(page, "call-later");
  await button(page, "Something hurts").click();
  await measure(page, "call-pain");
  await button(page, "End call").click();
  await expect(heading(page, "Call ended")).toBeVisible();

  await go(page, "/app/live?start=1");
  await button(page, "Change type").click();
  await measure(page, "type");
  await page.locator("button:visible", { hasText: "Something hurts" }).first().click();
  await measure(page, "workout-pain");

  await go(page, "/app/live?log=1");
  await page.getByRole("textbox", { name: "Squat, set 1, reps" }).fill("8");
  await page.getByRole("textbox", { name: "Note (optional)" }).fill("My knee hurts a bit");
  await button(page, "Confirm and save").click();
  await measure(page, "log-pain");
});
