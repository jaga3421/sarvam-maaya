import { randomUUID } from "node:crypto";
import type { HomeView } from "@/contracts/calls";
import { VOICE } from "../../playwright.config";
import { largeText } from "./layout";
import { fakeSarvam, watchMicrophones } from "./sarvam";
import { expect, type Page, test } from "./test";

// "Call live" in the chat: the real voice package and our real routes. These tests play the voice service.
test.use({ baseURL: VOICE.origin, launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 60_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function send(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.context().request.post(`/api/v1${path}`, { data, headers: { origin: VOICE.origin } });
  expect(response.ok(), `${path}: ${response.status()}`).toBe(true);
}
const homeOf = async (page: Page) => (await page.context().request.get("/api/v1/home")).json() as Promise<HomeView>;
async function open(page: Page, hasConsent = true) {
  const microphones = await watchMicrophones(page);
  const sarvam = await fakeSarvam(page);
  await send(page, "/invite", { code: "test-invite" });
  await send(page, "/session", { persona: "sample_beginner" });
  if (hasConsent) await send(page, "/consents", { kind: "calls", granted: true });
  await page.goto("/app/talk");
  await expect(button(page, "Call live")).toBeEnabled();
  return { sarvam, microphones };
}
async function tool(page: Page, sarvam: Awaited<ReturnType<typeof fakeSarvam>>, name: string, body: object) {
  const { agent_variables: { call_token } } = sarvam.messages[0] as { agent_variables: { call_token: string } };
  const response = await page.request.post(`/api/hooks/voice/${name}`, { data: { call_token, ...body }, headers: { authorization: `Bearer ${VOICE.hookSecret}` } });
  expect(response.ok()).toBe(true);
  return response.json() as Promise<{ ok: boolean; start: string }>;
}

test("she answers, moves the workout, and the chat is still there after it", async ({ page }) => {
  const { sarvam, microphones } = await open(page);
  await button(page, "Call live").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  expect(sarvam.messages[0]).toMatchObject({ agent_variables: { user_name: "Asha", call_token: expect.stringMatching(/^a\./) } });
  const { start } = await tool(page, sarvam, "update-workout", { action: "move", in_minutes: "90" });
  await expect(page.getByRole("region", { name: "Your next workout" })).toContainText(start.slice(1), { timeout: 9_000 });
  await button(page, "Mute").click();
  await expect(button(page, "Mute")).toHaveAttribute("aria-pressed", "true");
  expect(await microphones.on()).toBe(1);
  await button(page, "End call").click();
  await expect(page.getByRole("log", { name: "Talk with Maaya" })).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
  const home = await homeOf(page);
  expect(home.next!.when).toBe(start);
  expect(home.activeCall).toBeNull();
});

test("asks for the consent first, and an urgent report shows what to do", async ({ page }) => {
  const { sarvam } = await open(page, false);
  await button(page, "Call live").click();
  await button(page, "Yes, call me").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  await tool(page, sarvam, "report-pain", { area: "chest", urgent: "yes" });
  // She may still be saying it.
  await expect(page.getByRole("link", { name: "Call 112" })).toBeVisible({ timeout: 9_000 });
  await button(page, "Close").click();
  await expect(button(page, "End call")).toBeVisible();
  sarvam.send({ type: "server.action.interaction_end" });
  await expect(page.getByText("The call has ended.")).toBeVisible();
  await expect(button(page, "Back to the chat")).toBeFocused();
  await button(page, "Back to the chat").click();
  await expect(page.getByRole("log", { name: "Talk with Maaya" })).toBeVisible();
});

test("says so when she cannot pick up, and nothing listens", async ({ page }) => {
  const { microphones } = await open(page);
  await page.route("**/api/voice-link/**", (route) => route.fulfill({ status: 502, json: {} }));
  await button(page, "Call live").click();
  await expect(page.getByText("Maaya could not pick up. Try again, or go on in the chat.")).toBeVisible({ timeout: 25_000 });
  await expect(button(page, "Call again")).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
});

test("fits a small phone with large text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await largeText(page);
  await button(page, "Call live").click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button(page, "End call").click();
  await expect(button(page, "Call live")).toBeVisible();
});

test("without the agent there is no such button", async ({ page }) => {
  const plain = VOICE.origin.replace(/\d+$/, (port) => String(Number(port) - 1));
  const invite = await page.request.post(`${plain}/api/v1/invite`, { data: { code: "test-invite" }, headers: { origin: plain } });
  expect(invite.ok()).toBe(true);
  await page.request.post(`${plain}/api/v1/session`, { data: { persona: "sample_beginner" }, headers: { origin: plain } });
  await page.goto(`${plain}/app/talk`);
  await expect(page.getByRole("button", { name: /^Sound/ })).toBeVisible();
  await expect(page.getByRole("log", { name: "Talk with Maaya" }).locator("p, div").first()).toBeVisible();
  await expect(button(page, "Call live")).toHaveCount(0);
});

test("while resting, the button only says until when", async ({ page }) => {
  const { sarvam, microphones } = await open(page);
  await send(page, "/pain", { area: "other", urgent: true, source: "log" });
  await page.reload();
  await expect(page.getByRole("log")).toContainText("You are resting until");
  await button(page, "Call live").click();
  await expect(page.getByRole("log").getByText(/You are resting until .* Ask a doctor before you train again\./)).toHaveCount(2);
  await expect(button(page, "End call")).toHaveCount(0);
  expect(await microphones.on()).toBe(0);
  expect(sarvam.messages).toEqual([]);
});
