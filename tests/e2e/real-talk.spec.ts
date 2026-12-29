import { randomUUID } from "node:crypto";
import { MIC, put, REAL } from "./mic";
import { expect, type Page, test } from "./test";

// A conversation in the chat with the real Sarvam: one tap, two spoken sentences, two answers. `E2E_REAL=1 pnpm test:e2e real-talk.spec`.
test.use({ launchOptions: { args: MIC } });
test.describe.configure({ timeout: 90_000 });
test.skip(!REAL, "Only with the real Sarvam.");

const LATE = { timeout: 30_000 };
const bubbles = (page: Page) => page.getByRole("log").locator(":scope > div");
const line = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("one tap is enough to talk back and forth", async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers });
  await page.goto("/app/talk");
  await expect(bubbles(page)).toHaveCount(1);
  await put("What should I wear in the gym?");
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await expect(bubbles(page).nth(1)).toContainText(/wear/i, LATE);
  await put("And what can I eat before the workout?");
  await expect(bubbles(page).nth(2)).toContainText(/cloth|shoe|t-shirt/i, LATE);
  await expect(line(page, "Maaya is talking")).toBeVisible(LATE);
  await expect(line(page, "Talk now")).toBeVisible(LATE);
  await expect(bubbles(page).nth(3)).toContainText(/eat/i, LATE);
  await expect(bubbles(page)).toHaveCount(5, LATE);
  await expect(bubbles(page).nth(4)).toContainText(/light|banana|poha|snack|eat/i, LATE);
  console.log(await bubbles(page).allTextContents());
  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Type to Maaya" })).toBeVisible();
});
