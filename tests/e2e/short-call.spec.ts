import { randomUUID } from "node:crypto";
import { VOICE } from "../../playwright.config";
import { fakeSarvam } from "./sarvam";
import { expect, test } from "./test";

// The call that is filmed: the sample person after abs day, from the sign-in page to the saved sets. The language model is
// off here, so the coach says our own sentence. tests/routes/short-call.test.ts has the model's part.
test.use({ baseURL: VOICE.origin, launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });
test.describe.configure({ timeout: 90_000 });
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() }));

test("after abs day the coach rings, hears the sets and says what is next, and can ring again", async ({ page }) => {
  const sarvam = await fakeSarvam(page);
  const invited = await page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: VOICE.origin } });
  expect(invited.ok()).toBe(true);
  // She has no card any more, but can still be opened.
  expect((await page.context().request.post("/api/v1/session", { data: { persona: "after_abs_day" }, headers: { origin: VOICE.origin } })).ok()).toBe(true);
  await page.goto("/app/home");
  await expect(page.getByRole("heading", { name: "Done for today. Nice work." })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Push day").first()).toBeVisible();
  await expect(page.getByText("No sets saved yet.")).toBeVisible();
  for (const take of [1, 2]) {
    const before = sarvam.messages.length;
    await page.getByRole("button", { name: "Talk about it" }).click();
    if (take === 1) await page.getByRole("dialog").getByRole("button", { name: "Yes, call me" }).click();
    // The page opens the ringing screen by itself.
    await expect(page.getByRole("heading", { name: "Maaya is calling" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Answer", exact: true }).click();
    await expect.poll(() => sarvam.messages.slice(before).find(({ type }) => type === "client.action.interaction_start"), { message: `take ${take}` })
      .toMatchObject({ agent_variables: { call_style: "short", day_name: "abs day", user_name: "Meera" } });
    const { agent_variables: { call_token } } = sarvam.messages.slice(before).find(({ type }) => type === "client.action.interaction_start") as { agent_variables: { call_token: string } };
    const reply = await page.request.post("/api/hooks/voice/save-and-advise", {
      data: { call_token, sets_and_reps: "Three sets of 15 crunches", feeling: "Tired, but good" }, headers: { authorization: `Bearer ${VOICE.hookSecret}` },
    });
    expect(await reply.json()).toEqual({ ok: true, say: expect.stringMatching(/Tomorrow is push day, starting with push-ups at 7:00 PM\.$/) });
    await page.getByRole("button", { name: "End call" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Call ended" })).toBeVisible();
    await page.goto("/app/home");
  }
});

test("somebody who has trained and logged nothing lets the coach ring, and the coach saves the sets", async ({ page }) => {
  const sarvam = await fakeSarvam(page);
  await page.context().request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: VOICE.origin } });
  await page.goto("/login");
  await page.getByRole("button", { name: /Asha, about to work out/ }).click();
  await expect(page.getByRole("button", { name: "Talk now" })).toBeVisible({ timeout: 20_000 });
  // The workout has begun, but no set is saved.
  const home = await (await page.request.get("/api/v1/home")).json() as { next: { id: string } };
  expect((await page.request.post(`/api/v1/workouts/${home.next.id}/start`, { data: { virtualPt: false }, headers: { origin: VOICE.origin } })).ok()).toBe(true);
  for (const [path, data] of [["consents", { kind: "calls", granted: true }], ["calls", { kind: "post_workout", delaySeconds: 0 }]] as const) {
    expect((await page.request.post(`/api/v1/${path}`, { data, headers: { origin: VOICE.origin } })).ok()).toBe(true);
  }
  await page.reload();
  await page.getByRole("link", { name: "Answer" }).click({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Maaya is calling" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect.poll(() => sarvam.messages.find(({ type }) => type === "client.action.interaction_start"))
    .toMatchObject({ agent_variables: { call_style: "save", workout_status: "not_logged" } });
  await page.getByRole("button", { name: "End call" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Call ended" })).toBeVisible();
});
