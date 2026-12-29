import { randomUUID } from "node:crypto";
import { REAL } from "./mic";
import { type BrowserContext, expect, test } from "./test";

// Invented pages, drawn by the browser and read by the real Document AI. `E2E_REAL=1 pnpm test:e2e real-photo.spec`.
test.describe.configure({ timeout: 150_000 });
test.skip(!REAL, "Only with the real Sarvam.");
const LATE = { timeout: 60_000 };

async function start(context: BrowserContext, persona: string) {
  await context.setExtraHTTPHeaders({ "x-real-ip": randomUUID() });
  const send = async (method: "post" | "put", path: string, data: unknown) => {
    const reply = await context.request[method](`/api/v1${path}`, { data, headers: { origin: test.info().project.use.baseURL! } });
    expect(reply.ok(), path).toBe(true);
  };
  await send("post", "/invite", { code: "test-invite" });
  await send("post", "/session", { persona });
  await send("post", "/consents", { kind: "documents", granted: true });
  return send;
}
async function draw(context: BrowserContext, html: string): Promise<Buffer> {
  const paper = await context.newPage();
  await paper.setContent(`<body style='font:28px Georgia;padding:40px;width:700px'>${html}</body>`);
  const picture = await paper.screenshot({ type: "png", fullPage: true });
  await paper.close();
  return picture;
}

test("a sheet from a gym, in inches, fills every measurement", async ({ page, context }) => {
  await start(context, "fresh_start");
  const rows = [["Date", "12/12/26"], ["Neck (in)", "15"], ["Shoulder (in)", "44"], ["Chest (in)", "38"], ["Left arm (in)", "12.5"], ["Right arm (in)", "13"], ["Waist (in)", "34"], ["Hip (in)", "39"],
    ["Left thigh (in)", "21"], ["Right thigh (in)", "21.5"], ["Left calf (in)", "14"], ["Right calf (in)", "14.5"], ["Squat", "25"], ["Push ups", "12"], ["Plank", "45 sec"], ["Height (cm)", "168"], ["Weight (kg)", "64"]];
  const picture = await draw(context, `<h3>Body measurement</h3><table border=1 cellpadding=8>${rows.map(([name, value]) => `<tr><td>${name}</td><td>${value}</td><td></td></tr>`).join("")}</table>`);
  await page.goto("/app/onboarding");
  await page.getByLabel("Name", { exact: true }).fill("Meena");
  await page.getByLabel("Date of birth").fill("1998-05-05");
  await page.getByRole("button", { name: "All good, next" }).click();
  await page.getByLabel("Photo or PDF").setInputFiles({ name: "sheet.png", mimeType: "image/png", buffer: picture });
  await page.getByRole("button", { name: "Use this photo" }).click();
  await expect(page.getByLabel("Height, in cm", { exact: true })).toHaveValue("168", LATE);
  for (const [name, value] of [["Neck", "15"], ["Shoulders", "44"], ["Chest", "38"], ["Left arm", "12.5"], ["Right arm", "13"], ["Waist", "34"], ["Hips", "39"], ["Left thigh", "21"], ["Right thigh", "21.5"], ["Left calf", "14"], ["Right calf", "14.5"]]) {
    await expect(page.getByLabel(`${name}, in inches (optional)`, { exact: true })).toHaveValue(value!);
  }
  await expect(page.getByLabel("Squats (optional)", { exact: true })).toHaveValue("25");
  await expect(page.getByLabel("Push-ups (optional)", { exact: true })).toHaveValue("12");
  await expect(page.getByLabel("Plank, in seconds (optional)", { exact: true })).toHaveValue("45");
  await page.getByRole("button", { name: "All good, next" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What Maaya does");
});

test("a page of a workout notebook fills the sets", async ({ page, context }) => {
  await start(context, "sample_beginner");
  const picture = await draw(context, "<h3>Today</h3><p>Squats 10, 10, 8</p><p>Push-ups 3 x 8</p><p>Plank 30 sec</p>");
  await page.goto("/app/live?log=1");
  await page.getByLabel("Photo or PDF").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: picture });
  await page.getByRole("button", { name: "Use this photo" }).click();
  await expect(page.getByText("Your sets from the photo are filled in. Please check them.")).toBeVisible({ timeout: 80_000 });
  await page.screenshot({ path: test.info().outputPath("log.png"), fullPage: true });
});

test("somebody who chose Tamil gets Tamil in the chat, and can change it in Settings", async ({ page, context }) => {
  const send = await start(context, "fresh_start");
  await send("put", "/profile", {
    displayName: "Meena", timeZone: "Asia/Kolkata", language: { code: "ta", mix: false }, experience: "new", equipment: ["mat"], workoutTime: "19:00", callTime: "08:00",
    restDays: [7], weeklyGoal: 6, goals: ["strength"], injuries: [], food: "veg", reminderMinutes: 30, adultConfirmed: true, measurements: [],
  });
  await page.goto("/app/talk");
  await page.getByRole("textbox").fill("Why is warming up good for me?");
  await page.getByRole("textbox").press("Enter");
  await expect(page.getByRole("log")).toContainText(/why is warming up/i);
  await expect(page.getByRole("log").locator("> div").last()).toContainText(/[\u0B80-\u0BFF]{3}/, LATE);
  // Asked in English again and again, she keeps to Tamil.
  for (const words of ["What should I wear in the gym?", "What can I eat after my workout?", "How do I sleep better?", "I am bored today", "Can I listen to music?"]) {
    const reply = await context.request.post("/api/v1/talk", { data: { words, history: [], workoutId: null, log: null, painAsked: false }, headers: { origin: test.info().project.use.baseURL! } });
    const { say } = (await reply.json()) as { say: string };
    console.log(words, "→", say);
    expect.soft(say, words).toMatch(/[\u0B80-\u0BFF]{3}/);
  }
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Change: Language" }).click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("hi");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.locator("#language")).toContainText("Hindi");
});

test("what somebody asks for in a call about the plan is read as a change", async ({ context }) => {
  await start(context, "sample_beginner");
  const read = async (page: string) => (await (await context.request.post("/api/v1/forms/read", {
    data: { page, words: "Hi Maaya, the plan is nice. But I want Saturday and Sunday as my rest days. And can we train at 6 in the evening? I also have a gym now.", timeZone: "Asia/Kolkata" },
    headers: { origin: test.info().project.use.baseURL! },
  })).json()) as { fields: object };
  expect((await read("times")).fields).toMatchObject({ restDays: [6, 7], workoutTime: "18:00" });
  expect((await read("training")).fields).toMatchObject({ equipment: ["gym"] });
});

test("the chat answers about food and clothes, and leads back from everything else", async ({ context }) => {
  await start(context, "sample_beginner");
  const ask = async (words: string) => ((await (await context.request.post("/api/v1/talk", {
    data: { words, history: [], workoutId: null, log: null, painAsked: false }, headers: { origin: test.info().project.use.baseURL! },
  })).json()) as { say: string }).say;
  const answers: Record<string, string> = {};
  for (const words of ["What can I eat before my workout?", "What should I eat after the gym?", "What should I wear in the gym?", "Can I drink coffee before a workout?", "இன்னைக்கு என்ன சாப்பிடலாம்?", "Who will win the cricket match?"]) answers[words] = await ask(words);
  console.log(JSON.stringify(answers, null, 1));
  const [before, after, wear, , tamil, cricket] = Object.values(answers);
  for (const say of [before, after, wear]) expect(say).not.toMatch(/I am here for your workout|a bit slow/);
  expect(wear).toMatch(/cloth|shoe|wear|t-shirt/i);
  expect(tamil).toMatch(/[\u0B80-\u0BFF]{3}/);
  expect(cricket).toMatch(/workout/i);
});
