import { randomUUID } from "node:crypto";
import { expectReachable, largeText, SMALL, WINDOWS } from "./layout";
import { type BrowserContext, expect, type Page, SUPABASE, test } from "./test";

// Two tests look at what starts the tour.
test.use({ tour: true });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));
const headers = () => ({ origin: test.info().project.use.baseURL! });
const invite = (context: BrowserContext) => context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: headers() });
const demo = (page: Page) => page.getByRole("link", { name: "Try the demo" });
const cards = (page: Page) => page.getByRole("listitem").getByRole("button");

test("says what Maaya does, and names nobody else", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await invite(context);
  expect((await page.goto("/"))?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your gym buddy who calls you");
  for (const point of ["Plan your workout", "Talk it through before and after", "Log your sets by voice", "Stay consistent, day after day"]) {
    await expect(page.getByText(point, { exact: true })).toBeInViewport({ ratio: 1 });
  }
  expect(await page.locator("body").innerText()).not.toMatch(/sarvam|hackathon|\bmvp\b/i);
  expect(errors).toEqual([]);
});

test("a link to it has a title, a text and a picture, and search may show it", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Maaya: the gym buddy who notices");
  const meta = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`);
  await expect(meta("description")).toHaveAttribute("content", /workout coach/);
  await expect(meta("robots")).toHaveAttribute("content", "index, follow");
  for (const name of ["og:image", "twitter:image"]) {
    await expect(meta(name)).toHaveCount(1);
    const picture = await request.get(new URL((await meta(name).getAttribute("content"))!).pathname);
    expect([picture.status(), picture.headers()["content-type"]], name).toEqual([200, "image/jpeg"]);
  }
});

test("without the code both ways ask for it", async ({ page }) => {
  for (const name of ["Log in or sign up", "Try the demo"]) {
    await page.goto("/");
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await page.getByRole("link", { name }).click();
    await expect(page.getByLabel("Invite code")).toBeVisible();
  }
});

test("the demo has two people, and the back button and the link lead back", async ({ page, context }) => {
  await invite(context);
  await page.goto("/");
  await demo(page).click();
  await expect(page).toHaveURL(/\/login\?demo$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who do you want to be?");
  await expect(cards(page)).toHaveText([/Asha, about to work out/, /Ravi, missed yesterday/]);
  await page.goBack();
  await expect(demo(page)).toBeVisible();
  await demo(page).click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  await demo(page).click();
  await cards(page).last().click();
  await page.waitForURL("**/app/home");
  expect(await page.evaluate(() => sessionStorage.getItem("maaya.tour"))).toBe("1");
  // Whoever is signed in goes on.
  await page.goto("/");
  await expect(page).toHaveURL(/\/app\/home$/);
});

test("somebody can set it up without an account", async ({ page, context }) => {
  await invite(context);
  await page.goto("/login?demo");
  await page.getByRole("button", { name: "Set it up yourself" }).click();
  await page.waitForURL("**/app/onboarding");
  expect(await page.evaluate(() => sessionStorage.getItem("maaya.tour"))).toBeNull();
  await page.goto("/");
  await expect(page).toHaveURL(/\/app\/onboarding$/);
});

test("fits a small phone without scrolling, and every window and large text without a cut", async ({ page, context }) => {
  await invite(context);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/");
  await expect(demo(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(640);
  for (const path of ["/", "/login?demo"]) {
    await page.goto(path);
    for (const size of [...SMALL, ...WINDOWS]) {
      await page.setViewportSize(size);
      await expectReachable(page, `${path} ${size.width} x ${size.height}`);
    }
    await largeText(page);
    for (const size of SMALL) {
      await page.setViewportSize(size);
      await expectReachable(page, `${path} large text ${size.width} x ${size.height}`);
    }
  }
});

test("an account is made and opened from here", async ({ page, context }) => {
  test.skip(!SUPABASE, "needs the stand-in for Supabase");
  await invite(context);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const [email, password] = [page.getByLabel("Email"), page.getByLabel("Password", { exact: true })];
  const address = `${randomUUID()}@example.com`;
  await email.fill(address);
  await password.fill("test-wrong-password");
  await button("Log in").click();
  await expect(page.getByText("This email address and password do not work together.")).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("Forgot your password?")).toBeVisible();

  await button("Sign up").click();
  await expect(password).toBeFocused();
  await expect(email).toHaveValue(address);
  await expect(password).toHaveAttribute("autocomplete", "new-password");
  await password.fill("test-first-password");
  await button("Sign up").click();
  await page.waitForURL("**/app/onboarding");
  await context.clearCookies({ name: /^maaya_auth/ });

  await page.goto("/");
  await email.fill(address);
  await password.fill("test-first-password");
  await password.press("Enter");
  await page.waitForURL("**/app/onboarding");
});
