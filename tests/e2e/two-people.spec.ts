import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Page, SESSION, test } from "./test";
import type { HomeView } from "@/contracts/calls";
import type { ProfileView } from "@/contracts/profile";

// Two tabs of one browser. The second one changes the person, and the first one still shows the person before.

test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

async function send(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
}
/** What the server holds about whoever is signed in now. */
const read = async <T>(page: Page, path: string): Promise<T> => (await page.context().request.get(`/api/v1${path}`)).json() as Promise<T>;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const sheet = (page: Page) => page.getByRole("dialog");
const notice = (page: Page) => page.getByText("Somebody else is signed in on this device now. This page saves nothing more.");
const calls = (page: Page) => page.getByRole("switch", { name: "The coach may call me" });
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/two-people-${name}-${test.info().project.name}.png` });
}

async function openAsAsha(page: Page, path: string): Promise<void> {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  await send(page, "/consents", { kind: "calls", granted: true });
  await page.goto(path);
}
/** As people do it: "Switch person" and another card. */
async function becomeRavi(page: Page): Promise<void> {
  await button(page, "Switch person").click();
  await page.getByRole("button", { name: /Ravi/ }).click();
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
}
async function secondTabBecomesRavi(context: BrowserContext): Promise<Page> {
  const second = await context.newPage();
  await second.goto("/app/settings");
  await becomeRavi(second);
  return second;
}

test("settings of the person before save neither the weight nor the calls switch for the new one", async ({ page, context }) => {
  await openAsAsha(page, "/app/settings");
  await expect(calls(page)).toBeChecked();
  await secondTabBecomesRavi(context);
  await send(page, "/consents", { kind: "calls", granted: true });
  const ravi = await read<ProfileView>(page, "/profile");
  expect(ravi.profile!.displayName).toBe("Ravi");

  await button(page, "Change: Weight and height").click();
  const weight = sheet(page).getByLabel("Weight, in kg", { exact: true });
  await weight.fill("63.5");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page).getByText("Somebody else is signed in on this device now. Nothing was saved.")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Load again" })).toBeVisible();
  await expect(weight).toHaveValue("63.5");
  await shot(page, "sheet");
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(notice(page)).toBeVisible();

  await calls(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved." })).toBeVisible();
  await expect(calls(page)).toBeChecked();
  await shot(page, "calls");
  // The page is still the one of Asha, and nothing of Ravi is in it.
  await expect(page.getByText("Asha", { exact: true })).toBeVisible();
  await expect(page.getByText("Ravi")).toHaveCount(0);
  expect(await read(page, "/profile")).toEqual(ravi);

  // It does not sign Ravi out either.
  await button(page, "Switch person").click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved." })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings$/);
  expect(await read(page, "/profile")).toEqual(ravi);

  // Loaded again, it is the page of Ravi, and saves for Ravi.
  await notice(page).locator("..").getByRole("button", { name: "Load again" }).click();
  await expect(page.getByText("Ravi", { exact: true })).toBeVisible();
  await expect(notice(page)).toBeHidden();
  await calls(page).click();
  await expect(calls(page)).not.toBeChecked();
  expect((await read<ProfileView>(page, "/profile")).consents.calls?.granted).toBe(false);
});

test("\"It feels fine now\" of the person before never saves their profile for the new one", async ({ page, context }) => {
  await openAsAsha(page, "/app/settings");
  await send(page, "/pain", { area: "knee", urgent: false, source: "setup" });
  await page.reload();
  const fine = button(page, "Knee: it feels fine now");
  await expect(fine).toBeVisible();

  // The answer to its first step, still about Asha, waits until the person has changed.
  let letGo = () => {};
  const isChanged = new Promise<void>((resolve) => { letGo = resolve; });
  let isHeld = false;
  const saves: number[] = [];
  page.on("response", (response) => void (response.request().method() === "PUT" && response.url().endsWith("/profile") && saves.push(response.status())));
  await page.route("**/api/v1/profile", async (route) => {
    if (isHeld || route.request().method() !== "GET") return route.continue();
    isHeld = true;
    const response = await route.fetch();
    await isChanged;
    await route.fulfill({ response });
  });
  await fine.click();
  await expect.poll(() => isHeld).toBe(true);
  await secondTabBecomesRavi(context);
  const ravi = await read<ProfileView>(page, "/profile");
  expect(ravi.profile!.displayName).toBe("Ravi");

  // Without a new load of the page, so what was tapped goes on.
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  letGo();
  await expect.poll(() => saves).toEqual([403]);
  expect(await read(page, "/profile")).toEqual(ravi);
  // The page of Ravi has nothing to do with it.
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

test("home of the person before says it by itself, and never shows the plan of the new one", async ({ page, context }) => {
  await openAsAsha(page, "/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await secondTabBecomesRavi(context);
  // Home looks for a ring every few seconds.
  await expect(notice(page)).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(1_000);
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expect(page.getByText("Could not refresh.")).toBeHidden();
  await shot(page, "home");
  await button(page, "Load again").click();
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

test("a report that comes late is dropped unread, and the next person learns only that something was not saved", async ({ page, context }) => {
  await openAsAsha(page, "/app/settings");
  // The report waits until the person has changed. The mark that other tabs read is still the one of Asha.
  let letGo = () => {};
  const isChanged = new Promise<void>((resolve) => { letGo = resolve; });
  const answers: number[] = [];
  page.on("response", (response) => void (/\/(pain|decision)$/.test(response.url()) && answers.push(response.status())));
  await page.route("**/api/v1/pain", async (route) => {
    await isChanged;
    // Chrome has added the cookies of Asha already, and the browser has the ones of Ravi by now.
    const cookie = (await context.cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
    await route.continue({ headers: { ...route.request().headers(), cookie } });
  });
  await button(page, "Add").click();
  await sheet(page).getByRole("radio", { name: "Knee" }).check();
  await sheet(page).getByRole("radio", { name: "No", exact: true }).check();
  await sheet(page).getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Take care of it" })).toBeVisible({ timeout: 15_000 });
  await context.clearCookies({ name: SESSION });
  await send(page, "/session", { persona: "not_a_beginner" });
  letGo();
  await expect.poll(() => answers).toEqual([403]);
  await expect(page.getByText("Get help")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/knee/);

  await page.goto("/app/home");
  await expect(page.getByText("Welcome Ravi")).toBeVisible();
  await expect(page.getByText(/^A report made on this phone before was not saved/)).toBeVisible();
  await page.waitForTimeout(4_000);
  expect(answers).toEqual([403]);
  expect((await read<ProfileView>(page, "/profile")).profile!.injuries.filter(({ area }) => area === "knee")).toEqual([]);
});

test("a change of the person in one tab saves for the new one at once", async ({ page }) => {
  await openAsAsha(page, "/app/settings");
  await becomeRavi(page);
  const answers: number[] = [];
  page.on("response", (response) => void (response.url().includes("/api/v1/") && answers.push(response.status())));
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await button(page, "Change: Name and language").click();
  await sheet(page).getByLabel("Your name").fill("Ravi K");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByText("Ravi K", { exact: true })).toBeVisible();
  expect((await read<HomeView>(page, "/home")).displayName).toBe("Ravi K");
  expect(answers).not.toContain(403);
  await expect(notice(page)).toBeHidden();
});
