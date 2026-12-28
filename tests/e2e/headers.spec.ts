import { randomUUID } from "node:crypto";
import { expect, test } from "./test";

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));
const origin = () => ({ origin: test.info().project.use.baseURL! });

// test.ts lets every browser test fail when a page is refused something. This is about the headers themselves.
test("every page has its rules, works with them, and refuses a script that was put into it", async ({ page }) => {
  const { request } = page.context();
  await request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: origin() });
  await request.post("/api/v1/session", { data: { persona: "fresh_start" }, headers: origin() });
  for (const [path, isStrict] of [
    ["/nowhere", false], ["/login", true], ["/app/onboarding", true], ["/app/home", true], ["/app/live", true], ["/app/lab", true], ["/app/lab/voice", true],
  ] as const) {
    const response = (await page.goto(path))!;
    const headers = response.headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    // Two of them would both count, and the stricter one would win.
    expect((await response.headersArray()).filter(({ name }) => name.toLowerCase() === "content-security-policy"), path).toHaveLength(1);
    expect(headers["content-security-policy"]!.includes("'nonce-"), path).toBe(isStrict);
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("microphone=(self)");
    await page.waitForLoadState("networkidle");
  }
  // Whoever is signed in is sent on from the first page, so ask for it as somebody else.
  const front = await fetch(origin().origin);
  expect(front.headers.get("content-security-policy")).toMatch(/^(?!.*, default-src).*'nonce-/);
  const api = await request.get("/api/v1/home");
  expect(api.headers()["x-content-type-options"]).toBe("nosniff");
});

test("a script without the code of the page does not run", async ({ browser, baseURL }) => {
  // Its own context, because here a refusal is what must happen.
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto("/login");
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", `<img src="/none" onerror="window.wasRun = true">`);
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => "wasRun" in window)).toBe(false);
  await context.close();
});
