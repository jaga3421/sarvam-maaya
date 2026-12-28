import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "./test";
import { settled } from "./layout";

test.beforeEach(async ({ context, page, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers });
  await page.goto("/app/onboarding");
});

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const next = (page: Page) => page.getByRole("button", { name: "All good, next" }).click();
const tap = (page: Page, text: string) => page.getByLabel(text, { exact: true }).click();

async function fillBody(page: Page) {
  await page.getByLabel("Height, in cm", { exact: true }).fill("162");
  await page.getByLabel("Weight, in kg", { exact: true }).fill("64");
}

const bornInput = (page: Page) => page.getByLabel("Date of birth");
async function aboutYou(page: Page) {
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await bornInput(page).fill("1998-05-05");
}
async function seeCards(page: Page) {
  await expect(heading(page)).toHaveText("What Maaya does");
  for (let card = 1; card < 4; card++) {
    await expect(page.getByRole("status").filter({ hasText: "Card" })).toHaveText(`Card ${card} of 4`);
    await page.getByRole("button", { name: "Next card" }).click();
  }
  await page.getByRole("button", { name: "Let’s start" }).click();
}
const hurting = (page: Page) => page.getByRole("group", { name: "Does anything hurt now?" });
const having = (page: Page) => page.getByRole("group", { name: "What do you have?" });
async function training(page: Page, kit = "Dumbbells", hurts = "Nothing") {
  await expect(heading(page)).toHaveText("About your training");
  await tap(page, "I am new to this");
  await having(page).getByLabel(kit, { exact: true }).click();
  await tap(page, "Get stronger");
  await hurting(page).getByLabel(hurts, { exact: true }).click();
  await next(page);
}

async function answer(page: Page, kit = "Dumbbells", hurts = "Nothing") {
  await aboutYou(page);
  await next(page);
  await expect(heading(page)).toHaveText("Measurements");
  await fillBody(page);
  await next(page);
  await seeCards(page);
  await training(page, kit, hurts);
  await expect(heading(page)).toHaveText("Set your times");
  await next(page);
  await expect(heading(page)).toHaveText("Your plan");
}

test("with dumbbells there is a resistance day, and saying yes saves the consent", async ({ page, context }) => {
  await answer(page);
  await expect(page.getByText("Resistance").first()).toBeVisible();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("heading") })).toHaveCount(7);
  await expect(page.getByText("Rest", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Looks good" }).click();
  const sheet = page.getByRole("dialog", { name: "Let the coach call you?" });
  await expect(sheet).toContainText("Maaya is an AI coach, not a person. It rings you before and after a workout.");
  await expect(sheet).toContainText("Sarvam AI runs the voice service. It records and transcribes each call. Recordings are kept until we delete them.");
  await expect(sheet).toContainText("You can turn calls off in Settings at any time.");

  // Closing it is no answer, and a failed save can be tried again.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(heading(page)).toHaveText("Your plan");
  await page.getByRole("button", { name: "Looks good" }).click();
  await page.route("**/api/v1/consents", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Yes, call me" }).click();
  await expect(sheet.getByText("We could not connect.")).toBeVisible();
  expect((await (await context.request.get("/api/v1/home")).json()).callsConsent).toBe(false);
  await page.getByRole("button", { name: "Yes, call me" }).click();
  await page.waitForURL("**/app/home");
  expect((await (await context.request.get("/api/v1/home")).json()).callsConsent).toBe(true);

  // The questions do not come back empty.
  await page.goBack();
  await page.waitForURL("**/app/home");
});

test("without weights there is no resistance day, and refusing calls leads home", async ({ page, context }) => {
  await answer(page, "Nothing", "Knee");
  await expect(page.getByText("Calisthenics").first()).toBeVisible();
  await expect(page.getByText("Resistance")).toHaveCount(0);
  const left = page.getByRole("region", { name: "Left out for you" });
  await expect(left).toContainText("Needs dumbbells");
  await expect(left).toContainText("You told us your knee hurts");
  await page.getByRole("button", { name: "Looks good" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.waitForURL("**/app/home");
  expect((await (await context.request.get("/api/v1/home")).json())).toMatchObject({ callsConsent: false, displayName: "Meena" });
});

test("Back, reload and a failed save lose nothing", async ({ page }) => {
  let saves = 0;
  // The step about the body reads the same address.
  await page.route("**/api/v1/profile", async (route) => (route.request().method() === "PUT" && ++saves === 1 ? route.abort() : route.continue()));
  await answer(page);
  await expect(page.getByText("We could not connect.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();

  await page.goBack();
  await expect(heading(page)).toHaveText("Set your times");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(heading(page)).toHaveText("About your training");
  await expect(hurting(page).getByLabel("Nothing")).toBeChecked();
  await expect(page.getByLabel("Get stronger Main goal")).toBeChecked();
  await page.reload();
  await expect(heading(page)).toHaveText("About your training");
  await expect(page.getByLabel("Get stronger Main goal")).toBeChecked();

  await page.goForward();
  await page.goForward();
  await page.getByRole("button", { name: "Change something" }).click();
  await expect(heading(page)).toHaveText("About your training");
  await expect(page.getByLabel("Dumbbells")).toBeChecked();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(heading(page)).toHaveText("What Maaya does");
});

test("an area that is taken back before the plan is accepted brings its moves back", async ({ page, context }) => {
  const openAreas = async () => {
    const { profile } = await (await context.request.get("/api/v1/profile")).json();
    return profile.injuries.filter(({ cleared }: { cleared: boolean }) => !cleared).map(({ area }: { area: string }) => area);
  };
  await answer(page, "Dumbbells", "Knee");
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();
  await expect(page.getByText("Squat", { exact: true })).toHaveCount(0);
  expect(await openAreas()).toEqual(["knee"]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Back" }).click();
  await hurting(page).getByLabel("Nothing", { exact: true }).click();
  await next(page);
  await next(page);
  await expect(page.getByText("Squat", { exact: true }).first()).toBeVisible();
  expect(await openAreas()).toEqual([]);
});

test("a plan from paper takes the place of the first plan, without what hurts, and Maaya's comes back", async ({ page, context, baseURL }) => {
  await context.request.post("/api/v1/consents", { data: { kind: "documents", granted: true }, headers: { origin: baseURL! } });
  await answer(page, "Dumbbells", "Wrist");
  await expect(page.getByText("The next 7 days.")).toBeVisible();
  const read = async () => {
    await expect(page.getByRole("button", { name: /from a photo$/ })).toBeEnabled();
    await page.getByLabel("Photo or PDF").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 plan") });
    await page.getByRole("button", { name: "Use this PDF" }).click();
    await expect(heading(page)).toHaveText("Check your plan");
  };
  await read();
  await expect(page.getByRole("listitem").filter({ hasText: "Push-up" })).toContainText("You told us your wrist hurts");
  await page.goBack();
  await expect(heading(page)).toHaveText("Your plan");
  await expect(page.getByText("The next 7 days.")).toBeVisible();

  await read();
  await page.getByRole("button", { name: "Leave out: “Skipping”" }).click();
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(heading(page)).toHaveText("Your plan");
  await expect(heading(page)).toBeFocused();
  await expect(page.getByText("The next 7 days, from your own plan.")).toBeVisible();
  await expect(page.getByText("2 × 30 s", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("Squat", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Go back to Maaya’s plan" }).click();
  await page.getByRole("button", { name: "Use Maaya’s plan" }).click();
  await expect(page.getByText("The next 7 days.")).toBeVisible();
  await expect(page.getByText("Squat", { exact: true }).first()).toBeVisible();
});

test("Next explains what is wrong and goes to the first field", async ({ page }) => {
  const name = page.getByLabel("Name", { exact: true });
  await next(page);
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Enter your name, up to 40 characters.");
  await expect(bornInput(page)).toHaveAccessibleDescription("Enter your date of birth.");
  await name.fill("Meena");
  await expect(page.getByText("Enter your name")).toBeHidden();
  await next(page);
  await expect(bornInput(page)).toBeFocused();
  await bornInput(page).fill("1998-05-05");
  await page.getByLabel("Where do you live? (optional)").fill("a".repeat(61));
  await next(page);
  await expect(page.getByText("Use up to 60 characters.")).toBeVisible();
  await page.getByLabel("Where do you live? (optional)").fill("Chennai");
  await next(page);

  // Nothing is filled in for the person, and the page waits for both numbers.
  const height = page.getByRole("textbox", { name: "Height, in cm" });
  const weight = page.getByRole("textbox", { name: "Weight, in kg" });
  await expect(height).toHaveValue("");
  await expect(weight).toHaveValue("");
  await next(page);
  await expect(height).toBeFocused();
  await expect(page.getByText("Enter 30 to 250 kg, with one decimal at most.")).toBeVisible();
  await weight.fill("64");
  await height.fill("300");
  await next(page);
  await expect(height).toBeFocused();
  await expect(height).toHaveValue("300");
  await height.fill("170");
  await next(page);
  await seeCards(page);
  await next(page);
  await expect(page.getByLabel("I am new to this")).toBeFocused();
  await page.getByLabel("Which language do you want?").selectOption("ta");
  await expect(page.getByLabel("Which language do you want?")).toHaveAccessibleDescription(
    "Calls and screens are in English for now. A speaker still has to check what the coach says in Tamil. How to do each move is in it already, if we have it.");
  await tap(page, "Mix with English");
});

/** The birthday of somebody who turns 18 in so many days, where the browser is. */
const turns18In = (page: Page, days: number) => page.evaluate((more) => {
  const day = new Date();
  day.setDate(day.getDate() + more);
  day.setFullYear(day.getFullYear() - 18);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}, days);

test("somebody who turns 18 tomorrow has to wait, and today is fine", async ({ page }) => {
  let sent = 0;
  await page.route("**/api/v1/profile", (route) => (route.request().method() === "PUT" && sent++, route.continue()));
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await bornInput(page).fill(await turns18In(page, 1));
  await next(page);
  await expect(page.getByText("Maaya is only for people who are 18 or older.")).toBeVisible();
  await expect(bornInput(page)).toBeFocused();
  await bornInput(page).fill(await turns18In(page, 0));
  await next(page);
  await expect(heading(page)).toHaveText("Measurements");
  expect(sent).toBe(0);
});

test("without measurements the setup still works to the end", async ({ page, context }) => {
  await aboutYou(page);
  await next(page);
  await page.getByLabel("Height, in cm", { exact: true }).fill("162");
  await page.getByRole("button", { name: "Skip to next" }).click();
  await seeCards(page);
  await training(page);
  await next(page);
  await expect(page.getByText("You can add your measurements in Settings.")).toBeVisible();
  await page.getByRole("button", { name: "Looks good" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.waitForURL("**/app/home");
  const { profile } = await (await context.request.get("/api/v1/profile")).json();
  expect(profile).toMatchObject({ measurements: [], bornOn: "1998-05-05" });
});

test("feet and pounds are kept as cm and kg, and Settings shows them as they were told", async ({ page, context }) => {
  await aboutYou(page);
  await next(page);
  await fillBody(page);
  await tap(page, "ft + in");
  await expect(page.getByLabel("Feet", { exact: true })).toHaveValue("5");
  await expect(page.getByLabel("Inches", { exact: true })).toHaveValue("4");
  await tap(page, "lb");
  const pounds = page.getByRole("textbox", { name: "Weight, in lb" });
  await expect(pounds).toHaveValue("141");
  await page.getByLabel("Inches", { exact: true }).fill("14");
  await pounds.fill("20");
  await next(page);
  await expect(page.getByText("Enter 4 ft to 7 ft 6 in.")).toBeVisible();
  await expect(page.getByText("Enter 67 to 551 lb.")).toBeVisible();
  await page.getByLabel("Inches", { exact: true }).fill("6");
  await pounds.fill("150");
  await next(page);
  await seeCards(page);
  await training(page);
  await next(page);
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();
  const { profile } = await (await context.request.get("/api/v1/profile")).json();
  expect(profile).toMatchObject({ units: { height: "ft", weight: "lb" }, measurements: [{ heightCm: 167.6, weightKg: 68 }] });
  await page.getByRole("button", { name: "Looks good" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.waitForURL("**/app/home");
  await page.goto("/app/settings");
  await expect(page.getByText("150 lb, 5 ft 6 in")).toBeVisible();
});

test("a double tap does not press the button of the next page", async ({ page }) => {
  await aboutYou(page);
  await page.getByRole("button", { name: "All good, next" }).dblclick();
  await expect(heading(page)).toHaveText("Measurements");
  await page.waitForTimeout(600);
  await expect(heading(page)).toHaveText("Measurements");
  await expect(page.locator("[aria-invalid]")).toHaveCount(0);
});

test("numbers that are typed after a skip count", async ({ page }) => {
  await aboutYou(page);
  await next(page);
  await page.getByRole("button", { name: "Skip to next" }).click();
  await expect(heading(page)).toHaveText("What Maaya does");
  await page.getByRole("button", { name: "Back" }).click();
  await fillBody(page);
  await page.goForward();
  await expect(heading(page)).toHaveText("What Maaya does");
  await page.reload();
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("maaya.setup")!).draft);
  expect(kept).toMatchObject({ heightCm: 162, weightKg: 64, skipsBody: false });
});

test("the draft waits for the same person only", async ({ page, context, baseURL }) => {
  await aboutYou(page);
  await next(page);
  await fillBody(page);
  await page.close();
  const again = await context.newPage();
  await again.goto("/app/onboarding");
  await expect(heading(again)).toHaveText("Measurements");
  await expect(again.getByLabel("Height, in cm", { exact: true })).toHaveValue("162");
  const headers = { origin: baseURL! };
  await context.request.delete("/api/v1/session", { headers });
  await context.request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers });
  await again.goto("/app/onboarding");
  await expect(heading(again)).toHaveText("About you");
  await expect(again.getByLabel("Name", { exact: true })).toHaveValue("");
});

test("the cards turn with the arrow keys", async ({ page }) => {
  await aboutYou(page);
  await next(page);
  await page.getByRole("button", { name: "Skip to next" }).click();
  const card = page.getByRole("status").filter({ hasText: "Card" });
  await page.getByRole("list", { name: "What Maaya does" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(card).toHaveText("Card 2 of 4");
  await page.keyboard.press("ArrowLeft");
  await expect(card).toHaveText("Card 1 of 4");
});

test("works with the keyboard alone", async ({ page }) => {
  const press = async (...keys: string[]) => { for (const key of keys) await page.keyboard.press(key); };
  /** Tabs to a control, as a person would. */
  const reach = async (name: string) => {
    for (let i = 0; i < 40; i++) {
      await press("Tab");
      const found = await page.evaluate(() => {
        const at = document.activeElement as HTMLInputElement | null;
        return at?.labels?.[0]?.textContent || at?.getAttribute("aria-label") || at?.textContent || "";
      });
      if (found.startsWith(name)) return;
    }
    throw new Error(`Tab never reaches ${name}`);
  };
  await expect(heading(page)).toBeFocused();
  await reach("Name");
  await page.keyboard.type("Meena");
  await press("Tab");
  await bornInput(page).fill("1998-05-05");   // the parts of a date have another order in each country
  await reach("All good, next");
  await press("Enter");
  await expect(heading(page)).toHaveText("Measurements");
  await expect(heading(page)).toBeFocused();
  await reach("Height, in cm");
  await page.keyboard.type("162");
  await reach("Weight, in kg");
  await page.keyboard.type("64");
  await press("Enter");
  await expect(heading(page)).toHaveText("What Maaya does");
  await reach("Next card");
  const card = page.getByRole("status").filter({ hasText: "Card" });
  for (const at of [2, 3, 4]) {
    await press("Enter");
    await expect(card).toHaveText(`Card ${at} of 4`);
  }
  await press("Enter");
  await expect(heading(page)).toHaveText("About your training");
  await reach("I am new to this");
  await press("Space", "ArrowDown");
  await expect(page.getByLabel("I used to train")).toBeChecked();
  await reach("Mat");
  await press("Space");
  await reach("Move more freely");
  await press("Space");
  await reach("Nothing");
  await press("Space", "Enter");
  await expect(heading(page)).toHaveText("Set your times");
  await reach("All good, next");
  await press("Enter");
  await expect(heading(page)).toHaveText("Your plan");
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();
  await reach("Looks good");
  await press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await reach("Not now");
  await press("Enter");
  await page.waitForURL("**/app/home");
});

test("every step fits, also at twice the text size, and targets are large", async ({ page }) => {
  const check = async () => {
    const window = page.viewportSize()!;
    for (const [size, width] of [["100%", window.width], ["200%", window.width], ["200%", 360], ["200%", 320]] as const) {
      await page.setViewportSize({ ...window, width });
      await page.evaluate((value) => document.documentElement.style.setProperty("font-size", value, "important"), size);
      await settled(page);
      const wide = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((element) => !element.closest("ul[tabindex]") && element.getBoundingClientRect().right > innerWidth + 0.5)
        .map((element) => `${element.tagName} "${(element.textContent ?? "").slice(0, 30)}"`));
      expect(wide, `over the edge, ${size} at ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${size} at ${width}`).toBe(true);
      const tight = await page.evaluate(() => [...document.querySelectorAll("main form > :last-child > button")].filter((button) => {
        const words = document.createRange();
        words.selectNodeContents(button);
        const [text, box] = [words.getBoundingClientRect(), button.getBoundingClientRect()];
        return text.left < box.left + 8 || text.right > box.right - 8;
      }).map((button) => button.textContent));
      expect(tight, `words at the edge of their button, ${size} at ${width}`).toEqual([]);
    }
    await page.setViewportSize(window);
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    const small = await page.evaluate(() => [...document.querySelectorAll("main button, main select, main label:has(input), main input:not([type=checkbox], [type=radio])")]
      .map((element) => ({ text: element.textContent, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.width < 48 || box.height < 48)).map(({ text }) => text));
    expect(small).toEqual([]);
  };
  await aboutYou(page);
  await check();
  await next(page);
  await fillBody(page);
  await page.getByText("More measurements").click();
  await check();
  await tap(page, "ft + in");
  await tap(page, "lb");
  await check();
  await next(page);
  await expect(heading(page)).toHaveText("What Maaya does");
  await check();
  await seeCards(page);
  await having(page).getByLabel("Dumbbells").click();
  await check();
  await training(page, "Mat", "Knee");
  await check();
  await next(page);
  await expect(page.getByRole("button", { name: "Looks good" })).toBeVisible();
  await check();
});

test("needs a session, and keeps a finished person out", async ({ page, context, baseURL }) => {
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers });
  await page.goto("/app/onboarding");
  await page.waitForURL("**/app/home");
  await context.request.delete("/api/v1/session", { headers });
  await page.goto("/app/onboarding");
  await page.waitForURL("**/login");
});

test("someone who chose the wrong card can go back to the cards", async ({ page, context }) => {
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await page.evaluate(() => localStorage.setItem("maaya.workout.w", "{}"));
  await page.route("**/api/v1/session", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Choose another person" }).click();
  await expect(page.getByText("We could not connect.")).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Meena");
  await page.getByRole("button", { name: "Choose another person" }).click();
  await expect(heading(page)).toHaveText("Who do you want to be?");
  expect((await context.cookies()).map(({ name }) => name)).not.toContain("maaya_session");
  expect(await page.evaluate(() => localStorage.getItem("maaya.workout.w"))).toBeNull();
  await page.getByRole("button", { name: "Set it up yourself" }).click();
  await expect(heading(page)).toHaveText("About you");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Choose another person" })).toBeVisible();
  await aboutYou(page);
  await next(page);
  await expect(heading(page)).toHaveText("Measurements");
  await expect(page.getByRole("button", { name: "Choose another person" })).toHaveCount(0);
});

test("a number that cannot be read stops the step and stays in the box", async ({ page }) => {
  await aboutYou(page);
  await next(page);

  await fillBody(page);
  await page.getByText("More measurements").click();
  const waist = page.getByLabel("Waist, in cm (optional)", { exact: true });
  await expect(waist).toHaveAttribute("inputmode", "decimal");
  for (const typed of ["80 cm", "8o"]) {
    await waist.fill(typed);
    await next(page);
    await expect(page.getByText("Enter 40 to 200 cm, or leave it empty.")).toBeVisible();
    await expect(waist).toBeFocused();
    await expect(waist).toHaveValue(typed);
  }
  await page.reload();
  await expect(waist).toHaveValue("8o");
  await next(page);
  await expect(page.getByText("Enter 40 to 200 cm, or leave it empty.")).toBeVisible();
  await waist.fill("80,5");
  await next(page);
  await seeCards(page);
  await tap(page, "I am new to this");
  await tap(page, "Get stronger");
  await hurting(page).getByLabel("Nothing").click();
  await tap(page, "Dumbbells");
  const load = page.getByLabel("Weight in each hand, in kg", { exact: true });
  await load.fill("5 kg");
  await load.press("Enter");
  await expect(page.getByText("Enter 0.5 to 30 kg, or leave it empty.")).toBeVisible();
  await expect(load).toHaveValue("5 kg");
  await load.fill("");
  await next(page);

  for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await tap(page, day);
  const goal = page.getByLabel("Workouts each week", { exact: true });
  await expect(page.getByText("You train on one day, so this is 1.")).toBeVisible();
  await goal.fill("2");
  await next(page);
  await expect(page.getByText("You train on one day, so enter 1.")).toBeVisible();
});
