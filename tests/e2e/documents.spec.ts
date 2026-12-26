import { randomUUID } from "node:crypto";
import type { ProfileView } from "@/contracts/profile";
import { expectReachable, largeText, SMALL } from "./layout";
import { expect, type Page, test } from "./test";

test.describe.configure({ timeout: 90_000 });

/** Keeps what the page sends to be read where the test can look at it. */
test.beforeEach(async ({ context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const headers = { origin: baseURL! };
  await context.request.post("/api/v1/invite", { data: { code: "test-invite" }, headers });
  await context.request.post("/api/v1/session", { data: { persona: "sample_beginner" }, headers });
  await context.addInitScript(() => {
    const sent: Blob[] = [];
    Object.assign(window, { sent });
    const send = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).includes("/documents?") && init?.body instanceof Blob) sent.push(init.body);
      return send(input, init);
    };
  });
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const picker = (page: Page) => page.getByLabel("Photo or PDF");
const part = (page: Page) => page.getByRole("region", { name: "Fill in from a photo" });
const said = (page: Page) => part(page).getByRole("status");
/** What was sent, seen as a picture. The two corners tell which way up it is. */
const sentPages = (page: Page) => page.evaluate(async () => {
  const all = (window as unknown as { sent: Blob[] }).sent;
  return Promise.all(all.map(async (blob) => {
    const picture = await createImageBitmap(blob);
    const pen = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
    pen.drawImage(picture, 0, 0);
    const isRed = (x: number, y: number) => {
      const [r, g, b] = pen.getImageData(x, y, 1, 1).data;
      return r! > 180 && g! < 90 && b! < 90;
    };
    return {
      type: blob.type, width: picture.width, height: picture.height, text: new TextDecoder("latin1").decode(await blob.arrayBuffer()),
      redTopLeft: isRed(20, 20), redTopRight: isRed(picture.width - 20, 20),
    };
  }));
});

/** A photo as a phone saves it: lying on its side, with a note that says so, and with a place. Its red corner is at the top left. */
async function phonePhoto(page: Page): Promise<Buffer> {
  const plain = Buffer.from(await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 3000, height: 2000 });
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, 3000, 2000);
    pen.fillStyle = "#e00000";
    pen.fillRect(0, 0, 400, 400);
    return canvas.toDataURL("image/jpeg").split(",")[1]!;
  }), "base64");
  const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const exif = Buffer.concat([Buffer.from("Exif\0\0"), tiff, Buffer.from("GPS 13.0827 N 2026:12:26 SECRET-PHONE")]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(exif.length + 2, 2);
  return Buffer.concat([plain.subarray(0, 2), head, exif, plain.subarray(2)]);
}
const open = async (page: Page) => {
  await page.goto("/app/lab/document");
  await expect(button(page, "Fill in from a photo")).toBeVisible();
};
const choose = async (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => picker(page).setInputFiles(file);
const allow = (page: Page) =>
  page.context().request.post("/api/v1/consents", { data: { kind: "documents", granted: true }, headers: { origin: test.info().project.use.baseURL! } });

test("asks first, then sends the turned and smaller photo without its place and time, and gives a draft", async ({ page }) => {
  await open(page);
  const calls: string[] = [];
  page.on("request", (request) => request.method() !== "GET" && calls.push(new URL(request.url()).pathname));
  await button(page, "Fill in from a photo").click();
  const sheet = page.getByRole("dialog", { name: "Read it from a photo?" });
  await expect(sheet).toContainText("We take out only your height, weight and waist and do not keep the photo.");
  await expect(sheet).toContainText("Sarvam may keep it for up to 45 days. We cannot delete it sooner.");
  await expect(sheet).toContainText("This is a demo. Please use a made-up page, not your real health papers.");
  await sheet.getByRole("button", { name: "I will type it" }).click();
  await expect(sheet).toBeHidden();
  expect(calls).toEqual([]);

  await button(page, "Fill in from a photo").click();
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Choose a photo").click();
  await (await chooser).setFiles({ name: "IMG_1 Asha.jpg", mimeType: "image/jpeg", buffer: await phonePhoto(page) });
  await expect(page.getByAltText("The photo you chose")).toBeVisible();
  expect(calls).toEqual(["/api/v1/consents"]);

  await button(page, "Use this photo").click();
  await expect(said(page)).toHaveText("Reading your page. This can take up to a minute.");
  const field = page.getByLabel("Type here while a page is being read");
  await field.fill("170");
  await expect(said(page)).toHaveText("Done. Please check what we filled in.");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("170");
  await expect(page.locator("pre").last()).toContainText('"weightKg"');
  const [sent, ...more] = await sentPages(page);
  expect(more).toEqual([]);
  // Turned by a quarter, so the corner that was at the top left is now at the top right.
  expect(sent).toMatchObject({ type: "image/jpeg", width: 1467, height: 2200, redTopLeft: false, redTopRight: true });
  expect(sent!.text).not.toMatch(/Exif|GPS|SECRET|Asha/);
  expect(await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]))).not.toMatch(/64\.5|168|ticket/);
  await expect(page.getByAltText("The photo you chose")).toHaveCount(0);
});

test("the consent is asked once, and the switch takes it back", async ({ page }) => {
  await allow(page);
  await open(page);
  const toggle = page.getByLabel(/Read numbers and plans from my photos/);
  await expect(toggle).toBeChecked();
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Fill in from a photo").click();
  await chooser;
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await toggle.click();
  await expect.poll(async () => ((await (await page.request.get("/api/v1/profile")).json()) as ProfileView).consents.documents?.granted).toBe(false);
  await button(page, "Fill in from a photo").click();
  await expect(page.getByRole("dialog", { name: "Read it from a photo?" })).toBeVisible();
  // Agreeing there turns the switch on again.
  await button(page, "Choose a photo").click();
  await expect(toggle).toBeChecked();
});

/** How many pages have left the phone. */
const sentCount = (page: Page) => page.evaluate(() => (window as unknown as { sent: Blob[] }).sent.length);
const PDF = { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") };

test("with the switch turned off beside it, a chosen photo stays on the phone until the answer", async ({ page }) => {
  await allow(page);
  await open(page);
  await choose(page, { name: "a.jpg", mimeType: "image/jpeg", buffer: await phonePhoto(page) });
  await expect(button(page, "Use this photo")).toBeEnabled();
  // The change is still on its way when the photo is tapped.
  await page.route("**/api/v1/consents", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  }, { times: 1 });
  await page.getByLabel(/Read numbers and plans from my photos/).click();
  await button(page, "Use this photo").click();
  const sheet = page.getByRole("dialog", { name: "Read it from a photo?" });
  await expect(sheet).toBeVisible();
  expect(await sentCount(page)).toBe(0);
  await sheet.getByRole("button", { name: "I will type it" }).click();
  await expect(page.getByAltText("The photo you chose")).toBeVisible();
  expect(await sentCount(page)).toBe(0);

  await button(page, "Use this photo").click();
  await sheet.getByRole("button", { name: "Use this photo" }).click();
  await expect(said(page)).toHaveText("Done. Please check what we filled in.");
  expect(await sentCount(page)).toBe(1);
});

test("taken back in another tab, or without an answer from the server, nothing is sent", async ({ page, context }) => {
  await allow(page);
  await open(page);
  await choose(page, PDF);
  const other = await context.newPage();
  await open(other);
  const toggle = other.getByLabel(/Read numbers and plans from my photos/);
  await expect(toggle).toBeChecked();
  const saved = other.waitForResponse("**/api/v1/consents");
  await toggle.click();
  await saved;
  await button(page, "Use this PDF").click();
  await expect(page.getByRole("dialog", { name: "Read it from a photo?" })).toBeVisible();
  expect(await sentCount(page)).toBe(0);
  await page.keyboard.press("Escape");

  await allow(page);
  await page.route("**/api/v1/profile", (route) => route.abort());
  await button(page, "Use this PDF").click();
  await expect(said(page)).toContainText("We could not connect.");
  expect(await sentCount(page)).toBe(0);
});

test("a consent taken back while a page is being read ends the reading, and the next tap asks again", async ({ page }) => {
  await allow(page);
  await open(page);
  let asked = 0;
  await page.route("**/documents/result", (route) => (++asked === 1 ? route.fulfill({ json: { state: "reading", waitMs: 1_000 } }) : route.continue()));
  await choose(page, { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await button(page, "Use this PDF").click();
  await expect.poll(() => asked).toBe(1);
  await page.request.post("/api/v1/consents", { data: { kind: "documents", granted: false }, headers: { origin: test.info().project.use.baseURL! } });
  await expect(said(page)).toHaveText("Allow reading from photos first.");
  expect(asked).toBe(2);
  await button(page, "Fill in from a photo").click();
  await expect(page.getByRole("dialog", { name: "Read it from a photo?" })).toBeVisible();
});

test("a consent that is not saved sends nothing", async ({ page }) => {
  await open(page);
  await page.route("**/api/v1/consents", (route) => route.abort());
  await button(page, "Fill in from a photo").click();
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Choose a photo").click();
  await (await chooser).setFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await button(page, "Use this PDF").click();
  await expect(said(page)).toContainText("We could not connect.");
  expect(await page.evaluate(() => (window as unknown as { sent: Blob[] }).sent.length)).toBe(0);
});

test("a photo that this browser cannot open, a page with nothing on it, Stop, and leaving", async ({ page }) => {
  await allow(page);
  await open(page);
  const refused: string[] = [];
  page.on("console", (message) => message.text().includes("Content Security Policy") && message.text().includes("blob:") && refused.push(message.text()));
  await choose(page, { name: "IMG_2.HEIC", mimeType: "image/heic", buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1") });
  await expect(said(page)).toHaveText("We cannot open this photo. Take a new one, or type it.");
  expect(refused).toEqual([]);
  await expect(button(page, "Fill in from a photo")).toBeEnabled();

  let state: object = { state: "nothing", problem: "empty" };
  let asked = 0;
  await page.route("**/documents/result", (route) => {
    asked++;
    return route.fulfill({ json: state });
  });
  const pdf = { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") };
  const read = async () => {
    await choose(page, pdf);
    await button(page, "Use this PDF").click();
  };
  await read();
  await expect(said(page)).toHaveText("We could not find height, weight or waist on this page.");

  // What the page has and the draft does not is said together with the draft.
  state = { state: "done", draft: { kind: "measurements", date: null, heightCm: { value: 168, check: false }, weightKg: null, waistCm: null, unused: ["weight"] } };
  await read();
  await expect(said(page)).toHaveText("Done. Please check what we filled in. We could not use the weight on this page. Please fill it in yourself.");

  state = { state: "reading", waitMs: 500 };
  await read();
  await expect.poll(() => asked).toBeGreaterThan(2);
  await button(page, "Stop").click();
  await expect(button(page, "Fill in from a photo")).toBeVisible();
  await expect(part(page)).toBeFocused();
  let before = asked;
  await page.waitForTimeout(1_500);
  expect(asked).toBeLessThanOrEqual(before + 1);

  await read();
  await expect.poll(() => asked).toBeGreaterThan(before + 1);
  await page.getByRole("link", { name: "Back to the lab" }).click();
  await expect(page.getByRole("heading", { name: "Lab" })).toBeVisible();
  before = asked;
  await page.waitForTimeout(1_500);
  expect(asked).toBeLessThanOrEqual(before + 1);
});

test("a plan has its own button, and nothing there offers to type it", async ({ page }) => {
  await open(page);
  await page.getByLabel("My plan", { exact: true }).check();
  const plan = page.getByRole("region", { name: "Read my plan from a photo" });
  await plan.getByRole("button", { name: "Read my plan from a photo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Not now" }).click();
  await choose(page, { name: "IMG_2.HEIC", mimeType: "image/heic", buffer: Buffer.from("no picture") });
  await expect(plan.getByRole("status")).toHaveText("We cannot open this photo. Take a new one.");
});

test("works with the keyboard alone, and fits small screens and large text", async ({ page }) => {
  await open(page);
  await button(page, "Fill in from a photo").focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Read it from a photo?" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(button(page, "Fill in from a photo")).toBeFocused();
  await page.keyboard.press("Enter");
  await button(page, "Choose a photo").focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: await phonePhoto(page) });
  await expect(page.getByAltText("The photo you chose")).toBeVisible();
  for (const size of SMALL) {
    await page.setViewportSize(size);
    await expectReachable(page, `preview at ${size.width}`);
  }
  // For a moment after it appears it ignores taps, because a second tap was meant for the button before it.
  await expect(button(page, "Use this photo")).toBeEnabled();
  await button(page, "Use this photo").focus();
  await page.keyboard.press("Enter");
  await expect(said(page)).toHaveText("Done. Please check what we filled in.");
  await largeText(page);
  await button(page, "Fill in from a photo").scrollIntoViewIfNeeded();
  await expectReachable(page, "large text");
});
