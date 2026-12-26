import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as pain } from "@/app/api/v1/notes/pain/route";
import { POST as enter } from "@/app/api/v1/session/route";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { lines, post, setUpServer } from "./setup";

beforeEach(setUpServer);
afterEach(() => void vi.restoreAllMocks());
const context = { params: Promise.resolve({}) };
const signIn = async () =>
  (await enter(post("/api/v1/session", { persona: "sample_beginner" }, { cookie: `maaya_invite=${seal({ inv: inviteMark() })}` }), context)).headers.get("set-cookie")!.split(";")[0]!;
const ask = (note: unknown, cookie: string) => pain(post("/api/v1/notes/pain", { note }, { cookie }), context);

it("needs a signed-in person and a note of a fair length", async () => {
  expect((await ask("fine", "")).status).toBe(401);
  const cookie = await signIn();
  for (const note of ["", "  ", "x".repeat(2_001), 7]) expect((await ask(note, cookie)).status).toBe(400);
});

it("answers with yes or no only, and logs nothing of the note", async () => {
  const cookie = await signIn();
  expect(await (await ask("my secret knee hurts", cookie)).json()).toEqual({ ask: true });
  expect(await (await ask("a secret but good day", cookie)).json()).toEqual({ ask: false });
  expect(JSON.stringify(lines())).not.toContain("secret");
});
