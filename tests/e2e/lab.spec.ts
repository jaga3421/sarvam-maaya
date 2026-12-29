import { REAL } from "./mic";
import { readdirSync, readFileSync } from "node:fs";
import { expect, type Page, test } from "./test";
import { fakeSarvam, watchMicrophones } from "./sarvam";

// The real voice SDK runs here against a made-up server. Chrome plays a beep as the microphone.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test.beforeEach(async ({ context, baseURL }) => {
  const reply = await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers: { origin: baseURL! } });
  expect(reply.status()).toBe(204);
});

const result = (page: Page) => page.locator("pre");

test("the lab lists both tests", async ({ page }) => {
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /Microphone/ }).click();
  await expect(page.getByRole("heading", { name: "T6a. Microphone" })).toBeVisible();
  await page.getByRole("link", { name: "All tests" }).click();
  await page.getByRole("link", { name: /Live call/ }).click();
  await expect(page.getByRole("heading", { name: "T1. Live call" })).toBeVisible();
});

test("without settings the voice page says what is missing, and a try ends with a clear message", async ({ page }) => {
  test.skip(REAL, "It is about the stand-in.");
  await page.goto("/app/lab/voice");
  await expect(page.getByText("A live call is not possible yet.")).toBeVisible();
  for (const name of ["SARVAM_FAKE is 1", "SARVAM_ORG_ID", "SARVAM_WORKSPACE_ID", "SARVAM_PRE_AGENT_ID", "SARVAM_PRE_AGENT_VERSION"]) {
    await expect(page.getByRole("listitem").filter({ hasText: new RegExp(`^${name}\\b`) })).toBeVisible();
  }
  const named = await page.getByRole("listitem").allTextContents();
  expect(named.filter((text, at) => named.indexOf(text) !== at), "named twice").toEqual([]);
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(page.getByText("The call was not set up.")).toBeVisible();
  await expect(result(page)).toContainText("Connected: no (network)");
  await expect(page.getByRole("button", { name: "Start another call" })).toBeEnabled();
});

test("a call runs through the real voice package, and no key is in the page", async ({ page, context, baseURL }) => {
  const printed: string[] = [];
  page.on("console", (message) => printed.push(message.text()));
  const loaded: string[] = [];
  page.on("request", (request) => loaded.push(request.url()));
  const sarvam = await fakeSarvam(page);

  await page.goto("/app/lab/voice");
  const before = loaded.length;
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  // The voice package is fetched for the call and not before.
  expect(loaded.slice(before).some((address) => address.endsWith(".js"))).toBe(true);
  await expect(page.getByText("Maaya is listening")).toBeVisible();
  await expect.poll(() => sarvam.messages.some((message) => message.type === "client.media.audio_chunk")).toBe(true);

  sarvam.send({ type: "server.action.interaction_end" });
  await expect(result(page)).toContainText("Ended by: coach");
  const text = await result(page).innerText();
  expect(text).toContain("Connected: yes");
  expect(text).toContain("Interaction ID: interaction-1");
  expect(text).toContain("Live line goes to: voice.test");
  expect(text).toContain("Lines of text, Maaya / you: 1 / 0");
  expect(text).toContain("Requests that carried a key (must be 0): 0");
  expect(text).toMatch(/Scripts searched: [1-9]/);
  expect(text).toMatch(/Scripts that name a key header: [12]\n/);
  expect(text).toContain("Scripts that hold a key (must be 0): 0");
  expect(text).not.toMatch(/ticket|Asha/);

  expect(sarvam.headers).toHaveLength(1);
  expect(sarvam.headers[0]).toMatchObject({ "x-lab": "1", "x-api-key": "" });
  expect(sarvam.messages[0]).toMatchObject({
    initial_language_name: "Tamil", agent_variables: { user_name: "Asha", call_token: "lab-has-no-call" },
  });
  expect(printed.join("\n")).not.toMatch(/ticket|Asha|\[SDK\]/);

  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL! });
  await page.getByRole("button", { name: "Copy the result" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied" })).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
});

test("a lost line and hanging up both end the call", async ({ page }) => {
  const sarvam = await fakeSarvam(page);
  await page.goto("/app/lab/voice");
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  sarvam.drop();
  await expect(result(page)).toContainText("Ended by: network, gone");

  await page.getByRole("button", { name: "Start another call" }).click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  await page.getByRole("button", { name: "Mute me" }).click();
  await expect(page.getByRole("button", { name: "Unmute me" })).toBeVisible();
  await page.getByRole("button", { name: "Hang up" }).click();
  await expect(result(page)).toContainText("Ended by: user");
});

test("the microphone page records, plays and asks twice", async ({ page }) => {
  await page.goto("/app/lab/mic");
  await page.getByRole("button", { name: "Ask for the microphone" }).click();
  await expect(page.getByText("Recording 3 seconds…")).toBeVisible();
  await expect(page.getByText("Playing your recording.")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/^Your recording\./)).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Ask again" }).click();
  await expect(result(page)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "More: How often did the phone ask you?" }).click();
  await page.getByRole("radio", { name: "yes" }).check();
  const text = await result(page).innerText();
  expect(text).toMatch(/Round 1: allowed, \d+ ms, .*bytes [1-9]\d* audio\/.*played yes/);
  expect(text).toMatch(/Round 2: allowed/);
  expect(text).toContain("Heard the recording: yes");
});

test("leaving while the voice files load starts no call and leaves no microphone on", async ({ page }) => {
  const sarvam = await fakeSarvam(page);
  const microphones = await watchMicrophones(page);
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /Live call/ }).click();
  await expect(page.getByRole("button", { name: "Start the call" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  let held = 0;
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    held++;
    await gate;
    await route.continue();
  });
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect.poll(() => held).toBeGreaterThan(0);
  expect(await microphones.on()).toBe(1);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Lab", exact: true })).toBeVisible();
  await expect.poll(microphones.on).toBe(0);
  release();
  await page.waitForTimeout(1_500);
  expect(await microphones.on()).toBe(0);
  expect(await microphones.opened()).toBe(1);
  expect(sarvam.headers).toHaveLength(0);
  expect(sarvam.messages).toHaveLength(0);
});

test("leaving during a call hangs up and turns the microphone off", async ({ page }) => {
  await fakeSarvam(page);
  const microphones = await watchMicrophones(page);
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /Live call/ }).click();
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(page.getByText("Maaya is listening")).toBeVisible();
  await expect.poll(microphones.on).toBeGreaterThan(0);
  await page.goBack();
  await expect.poll(microphones.on).toBe(0);
});

test("a call that starts offline says so, and works again later", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fakeSarvam(page);
  const microphones = await watchMicrophones(page);
  await page.goto("/app/lab/voice");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(page.getByText("The call was not set up. Check your internet.")).toBeVisible();
  await expect(result(page)).toContainText("Connected: no (network)");
  await expect(page.getByRole("button", { name: "Start another call" })).toBeFocused();
  expect(await microphones.on()).toBe(0);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Start another call" }).click();
  await expect(page.getByText("Hi Asha, ready?")).toBeVisible();
  await page.getByRole("button", { name: "Hang up" }).click();
  await expect(result(page)).toContainText("Ended by: user");
  await expect(page.getByRole("button", { name: "Start another call" })).toBeFocused();
  expect(errors).toEqual([]);
});

test("the search for the key gives up on a script that never answers", async ({ page }) => {
  await page.goto("/app/lab/voice");
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.src = "/slow.js";
    document.body.append(script);
  });
  await page.route("**/slow.js", () => {});
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(result(page)).toContainText("Scripts that could not be read: 1", { timeout: 10_000 });
});

test("the microphone page makes one recording at a time and turns each microphone off", async ({ page }) => {
  const microphones = await watchMicrophones(page);
  await page.goto("/app/lab");
  await page.getByRole("link", { name: /Microphone/ }).click();
  await page.getByRole("button", { name: "Ask for the microphone" }).click();
  await expect(page.getByText("Playing your recording.")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await page.getByRole("button", { name: "Ask again" }).click();
  // The playback of round 1 ends in the middle of round 2.
  await expect(page.getByText("Recording 3 seconds…")).toBeVisible();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.ended), { timeout: 10_000 }).toBe(true);
  await expect(page.locator("button[aria-busy]")).toHaveCount(1);
  expect(await microphones.on()).toBe(1);
  await expect(result(page)).toBeVisible({ timeout: 10_000 });
  expect(await microphones.on()).toBe(0);
  expect(await microphones.opened()).toBe(2);
  await expect(result(page)).not.toContainText("Round 3");
  // Playing it once more does not hide the questions.
  await page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.play());
  await expect(page.getByText("Playing your recording.")).toBeVisible();
  await expect(result(page)).toBeVisible();

  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByRole("button", { name: "Ask for the microphone" }).click();
  await expect.poll(microphones.on).toBe(1);
  await page.getByRole("link", { name: "All tests" }).click();
  await expect.poll(microphones.on).toBe(0);
});

test("a refused microphone is explained on both pages", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("no", "NotAllowedError");
    };
  });
  await page.goto("/app/lab/mic");
  await page.getByRole("button", { name: "Ask for the microphone" }).click();
  await expect(page.getByText("The microphone did not open.")).toBeVisible();
  await page.goto("/app/lab/voice");
  await page.getByRole("button", { name: "Start the call" }).click();
  await expect(page.getByText("The microphone did not open.")).toBeVisible();
  await expect(result(page)).toContainText("Connected: no (mic)");
});

test("strangers see neither page", async ({ browser, baseURL }) => {
  const stranger = await browser.newContext({ baseURL });
  for (const path of ["/app/lab", "/app/lab/voice", "/app/lab/mic"]) {
    const reply = await stranger.request.get(path);
    expect(reply.status()).toBe(404);
    expect(await reply.text()).not.toMatch(/T1\.|T6a|SARVAM_/);
  }
  expect((await stranger.request.get("/api/voice-link/orgs/x/workspaces/x/apps/pre/url", { headers: { "x-lab": "1" } })).status()).toBe(401);
  await stranger.close();
});

test("both pages fit the screen at twice the text size", async ({ page }) => {
  for (const path of ["/app/lab/voice", "/app/lab/mic"]) {
    await page.goto(path);
    await page.addStyleTag({ content: "html { font-size: 200% !important }" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("no script holds the name of a secret or the text of the test pages", () => {
  const files = readdirSync(".next/static", { recursive: true, encoding: "utf8" }).filter((path) => /\.(?:js|css|map|json)$/.test(path));
  expect(files.length).toBeGreaterThan(0);
  const names = /SARVAM_|sarvam_key|sarvam_voice_key|SESSION_SECRET|INVITE_CODE|VOICE_HOOK_SECRET|VAPID_PRIVATE_KEY|KV_REST_API|SUPABASE_SECRET_KEY|CRON_SECRET/;
  for (const path of files) {
    const text = readFileSync(`.next/static/${path}`, "utf8");
    expect(text.match(names)?.[0], path).toBeUndefined();
    expect(text.match(/T1\. Live call|Hi Asha|Ask for the microphone/)?.[0], path).toBeUndefined();
  }
});

test("the page test shows what was copied beside the draft, and its result has only counts", async ({ page, context, baseURL }) => {
  test.skip(REAL, "Its pages are made up by the stand-in.");
  await context.request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers: { origin: baseURL! } });
  await page.goto("/app/lab/document");
  const file = { name: "Asha private.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) };
  await page.getByLabel(/A made-up page/).setInputFiles(file);
  await expect(result(page).first()).toContainText('"height": "168 cm"');
  await expect(result(page).nth(1)).toContainText('"heightCm"');
  await page.getByRole("group", { name: "Is the draft useful?" }).getByRole("radio", { name: "Yes" }).check();
  await page.getByRole("radio", { name: "A workout plan" }).check();
  await page.getByLabel(/A made-up page/).setInputFiles(file);
  await expect(result(page).last()).toContainText("Useful: 1 / 2");
  await expect(result(page).last()).toContainText(/Page 2: A workout plan, \d+\.\d s, 1 days, 3 moves, 1 unknown, 1 to check/);
  expect(await result(page).last().innerText()).not.toMatch(/168|64\.5|Pushups|Asha/);
  await page.getByLabel(/A made-up page/).setInputFiles({ ...file, buffer: Buffer.from("<svg>") });
  await expect(page.getByRole("alert").filter({ hasText: "We cannot open this file." })).toBeVisible();
});
