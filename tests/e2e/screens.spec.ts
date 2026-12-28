import { randomUUID } from "node:crypto";
import { MIC, put } from "./mic";
import { expect, type Page, stayWithTheLog, test } from "./test";
import type { CallCard, HomeView } from "@/contracts/calls";

// Each screen can be read (contrast), heard (names, one title, language) and used with the keyboard alone.
test.describe.configure({ timeout: 90_000 });
// Chrome plays a beep as the microphone, so nobody's voice is recorded.
test.use({ launchOptions: { args: MIC } });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const origin = () => ({ origin: test.info().project.use.baseURL! });
async function send<T>(page: Page, path: string, data: unknown): Promise<T> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: origin() });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
  return (await response.text().then((text) => (text ? JSON.parse(text) : null))) as T;
}
const homeOf = async (page: Page) => (await page.context().request.get("/api/v1/home")).json() as Promise<HomeView>;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

/** Text that is too pale for its ground: under 4.5, or under 3 when it is large. What is switched off may be pale. */
const paleTexts = (page: Page) => page.evaluate(() => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  /** The browser itself turns any way to write a colour into numbers. */
  const rgba = (color: string): [number, number, number, number] => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
  };
  type Rgb = [number, number, number];
  const over = ([r, g, b, a]: [number, number, number, number], under: Rgb): Rgb =>
    [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a)];
  const light = (color: Rgb) => {
    const [r, g, b] = color.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const top = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
  const found: string[] = [];
  const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement!;
    const text = node.textContent!.trim();
    // The big letters of the name are a logo, in the colours of the brand. The title below them says the name again.
    if (text === "MAAYA" && ["/", "/login"].includes(location.pathname)) continue;
    if (!text || element.closest("script, style, option, :disabled, [aria-disabled=true]")) continue;
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const box = element.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    const chain: Element[] = [];
    for (let at: Element | null = element; at; at = at.parentElement) chain.unshift(at);
    const ground = chain.reduce<Rgb>((under, at) => over(rgba(getComputedStyle(at).backgroundColor), under), [255, 255, 255]);
    const style = getComputedStyle(element);
    const seen = chain.reduce((all, at) => all * Number(getComputedStyle(at).opacity), 1);
    const [r, g, b, a] = rgba(style.color);
    const [one, two] = [light(over([r, g, b, a * seen], ground)), light(ground)];
    const ratio = (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
    const size = parseFloat(style.fontSize);
    const least = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < least) found.push(`"${text.slice(0, 40)}" ${ratio.toFixed(2)}`);
  }
  return found;
});

/** Goes through the page with Tab. Gives what cannot be reached and what does not show that it is reached. */
async function keyboardProblems(page: Page): Promise<string[]> {
  const count = await page.evaluate(() => {
    const top = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
    const all = [...top.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")].filter((element) =>
      !element.matches(":disabled, [tabindex='-1']") && element.checkVisibility({ visibilityProperty: true }));
    all.forEach((element) => (element.dataset.waits = element instanceof HTMLInputElement && element.type === "radio" ? `radio ${element.name}` : "1"));
    // A time field has a stop for the hour, the minute and AM or PM.
    return all.length + 3 * all.filter((element) => element instanceof HTMLInputElement && element.type === "time").length;
  });
  const problems: string[] = [];
  for (let i = 0; i < count + 8; i++) {
    await page.keyboard.press("Tab");
    const problem = await page.evaluate(() => {
      const at = document.activeElement as HTMLElement | null;
      if (!at?.dataset.waits) return null;
      const group = at.dataset.waits;
      if (group === "1") delete at.dataset.waits;
      // The arrows go to the other ones of a group.
      else document.querySelectorAll<HTMLElement>("[data-waits]").forEach((other) => other.dataset.waits === group && delete other.dataset.waits);
      const shows = [at, at.closest("label"), at.parentElement].some((element) => {
        if (!element) return false;
        const { outlineStyle, outlineWidth } = getComputedStyle(element);
        return outlineStyle !== "none" && parseFloat(outlineWidth) >= 2;
      });
      return shows ? null : `no focus ring: ${at.tagName} ${(at.getAttribute("aria-label") ?? at.textContent ?? "").trim().slice(0, 40) || at.id}`;
    });
    if (problem) problems.push(problem);
  }
  const missed = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-waits]")].map((element) => {
    delete element.dataset.waits;
    return `not reached: ${element.tagName} ${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40) || element.id}`;
  }));
  return [...problems, ...missed];
}

async function expectAccessible(page: Page, where: string) {
  await page.waitForTimeout(700);   // colours that fade in, and the moment in which a new view ignores taps
  expect(await page.locator("html").getAttribute("lang"), where).toBe("en");
  await expect(page, where).toHaveTitle(/\S/);
  const { titles, twice } = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
    return {
      titles: [...document.querySelectorAll("h1")].filter((title) => title.checkVisibility()).length,
      twice: ids.filter((id, index) => ids.indexOf(id) !== index),
    };
  });
  expect(titles, `${where}: one title`).toBe(1);
  expect(twice, `${where}: ids`).toEqual([]);
  const nameless = (await page.locator("body").ariaSnapshot()).split("\n")
    .filter((line) => /^\s*- (button|link|textbox|checkbox|switch|radio|radiogroup|combobox|spinbutton|img|dialog|heading)( \[[^\]]*\])*:?( ?)$/.test(line));
  expect(nameless, `${where}: names`).toEqual([]);
  expect.soft(await paleTexts(page), `${where}: contrast`).toEqual([]);
  expect.soft(await keyboardProblems(page), `${where}: keyboard`).toEqual([]);
}

async function signIn(page: Page, persona: string) {
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona });
}
async function signInToday(page: Page): Promise<HomeView> {
  await signIn(page, "sample_beginner");
  await send(page, "/consents", { kind: "calls", granted: true });
  const home = await homeOf(page);
  if (home.next!.when.startsWith("today")) return home;
  return (await send<{ home: HomeView }>(page, `/workouts/${home.next!.id}/decision`, { action: "move", to: { inMinutes: 5 } })).home;
}

test("sign-in and setup", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Invite code")).toBeVisible();
  await expectAccessible(page, "code");
  await button(page, "Continue").click();
  await expect(page.getByText("Enter your invite code.")).toBeVisible();
  await expectAccessible(page, "code with an error");
  await send(page, "/invite", { code: "test-invite" });
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Who do you want to be?" })).toBeVisible();
  await expectAccessible(page, "people");
  await page.goto("/");
  await expectAccessible(page, "front page");

  await signIn(page, "fresh_start");
  await page.goto("/app/onboarding");
  const next = async (name: string, ...taps: string[]) => {
    await expect(heading(page, /\S/)).toBeVisible();
    await expectAccessible(page, `setup: ${name}`);
    for (const tap of taps) await page.getByLabel(tap, { exact: true }).click();
    await button(page, "All good, next").click();
  };
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await next("you");
  await expect(heading(page, "Measurements")).toBeVisible();
  await page.getByLabel("Height, in cm", { exact: true }).fill("162");
  await page.getByLabel("Weight, in kg", { exact: true }).fill("64");
  await page.getByText("More measurements").click();
  await next("body");
  await expect(heading(page, "What Maaya does")).toBeVisible();
  await expectAccessible(page, "setup: cards");
  for (let card = 1; card < 4; card++) {
    await expect(page.getByText(`Card ${card} of 4`)).toBeAttached();
    await button(page, "Next card").click();
  }
  await button(page, "Let’s start").click();
  await expect(heading(page, "About your training")).toBeVisible();
  await page.getByRole("group", { name: "Does anything hurt now?" }).getByLabel("Nothing").click();
  await next("training", "I am new to this", "Dumbbells", "Get stronger");
  await expect(heading(page, "Set your times")).toBeVisible();
  await next("times");
  await expect(heading(page, "Last step")).toBeVisible();
  await expect(button(page, "Allow calls")).toBeVisible();
  await expectAccessible(page, "last step");
  await button(page, "Allow calls").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page, "consent");
});

test("home, settings and the test pages", async ({ page }) => {
  await signInToday(page);
  await page.goto("/app/home");
  await expect(page.getByText("Welcome Asha")).toBeVisible();
  await expectAccessible(page, "home");
  await button(page, "Reschedule").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page, "reschedule");
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { name: "Training" })).toBeVisible();
  await expectAccessible(page, "settings");
  await button(page, "Change: Times").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page, "settings, times");
  for (const path of ["/app/lab", "/app/lab/voice", "/app/lab/mic", "/app/lab/set"]) {
    await page.goto(path);
    await expect(heading(page, /\S/)).toBeVisible();
    await expectAccessible(page, path);
  }
});

test("the call", async ({ page }) => {
  await signInToday(page);
  const { call } = await send<{ call: CallCard }>(page, "/calls", { kind: "pre_workout", delaySeconds: 0 });
  await expect.poll(async () => (await homeOf(page)).activeCall?.state).toBe("ringing");
  await page.goto(`/app/live?call=${call.id}`);
  await expect(heading(page, "Coach is calling")).toBeVisible();
  await expectAccessible(page, "ringing");
  await button(page, "Answer").click();
  await expect(button(page, "Later today")).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, "in the call");
  await button(page, "Later today").click();
  await expectAccessible(page, "later today");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await button(page, "End call").click();
  await expect(heading(page, "Call ended")).toBeVisible();
  await expectAccessible(page, "after the call");
});

test("a sheet with a time is closed and saved with the keyboard alone", async ({ page }) => {
  await signInToday(page);
  await page.goto("/app/settings");
  const dialog = page.getByRole("dialog");
  for (const name of ["Close", "Save"]) {
    await button(page, "Change: Times").focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    const target = dialog.getByRole("button", { name });
    for (let i = 0; i < 40 && !(await target.evaluate((element) => element === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(button(page, "Change: Times")).toBeFocused();
  }
});

test("the workout, pain and the log", async ({ page }) => {
  await signInToday(page);
  await page.goto("/app/live?start=1");
  await expect(button(page, "Set 1 done")).toBeVisible();
  await expectAccessible(page, "move");
  await button(page, "Set 1 done").click();
  await expect(heading(page, "Rest")).toBeVisible();
  await expectAccessible(page, "rest");
  await button(page, "Something hurts").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page, "where it hurts");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await button(page, "Skip rest").click();
  await stayWithTheLog(page);
  await button(page, "Finish").click();
  await expect(heading(page, "How did it go?")).toBeVisible();
  await expectAccessible(page, "log");
  await button(page, "Confirm and save").click();
  await expect(heading(page, "Saved.")).toBeVisible();
  await expectAccessible(page, "saved");
});

test("a hold and the advice for urgent pain", async ({ page }) => {
  const home = await signInToday(page);
  await send(page, `/workouts/${home.next!.id}/type`, { type: "yoga" });
  await page.goto("/app/live?start=1");
  await expect(button(page, "Skip this move")).toBeVisible();
  for (let i = 0; i < 6 && !(await button(page, "Start hold").isVisible()); i++) {
    await button(page, "Skip this move").click();
    await page.waitForTimeout(1_000);
  }
  await button(page, "Start hold").click();
  await expect(heading(page, /^Hold /)).toBeVisible({ timeout: 10_000 });
  await expectAccessible(page, "hold");
  await button(page, "Something hurts").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Yes" }).check();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "Get help now")).toBeVisible();
  await expectAccessible(page, "urgent");
});

test("the chat with its sets", async ({ page }) => {
  await signInToday(page);
  await page.goto("/app/talk");
  await expect(button(page, "Log my workout")).toBeVisible();
  await expectAccessible(page, "chat");
  await page.goto("/app/talk?log=today");
  await expect(page.getByRole("log")).toContainText("Tell me what you did.");
  const ms = await put("Push-ups 10, 8 and squats 12. It was hard.");
  await page.waitForTimeout(700);
  await button(page, "Talk").click();
  await expect(button(page, "Talk")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(ms + 700);
  await button(page, "Talk").click();
  await expect(page.getByRole("region", { name: "Your sets" })).toBeVisible({ timeout: 20_000 });
  await expectAccessible(page, "chat, the sets");
  await button(page, "Change by hand").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page, "chat, by hand");
});

test("the plan, form check and the menu", async ({ page }) => {
  await signInToday(page);
  for (const path of ["/app/plan", "/app/form-check"]) {
    await page.goto(path);
    await expect(heading(page, /\S/)).toBeVisible();
    await expectAccessible(page, path);
  }
  await page.goto("/app/home");
  await button(page, "Menu").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page, "menu");
});

test.describe("with the tour", () => {
  test.use({ tour: true });
  test("the tour", async ({ page }) => {
    await signInToday(page);
    await page.addInitScript(() => sessionStorage.setItem("maaya.tour", "1"));
    await page.goto("/app/home");
    await expect(page.getByRole("heading", { level: 1, name: "Let Maaya call you" })).toBeVisible();
    await expectAccessible(page, "ready for calls");
    await button(page, "Not now").click();
    await expect(page.getByRole("dialog", { name: "A short tour" })).toBeVisible();
    await expectAccessible(page, "tour");
  });
});
