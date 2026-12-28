import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getDeps, getStores } from "@/server/container";
import { seal } from "@/server/cookies";
import { ownerOf, visitor } from "@/server/session";
import { startSession } from "@/services/session";
import { setUpServer } from "../routes/setup";

let session: string | undefined;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === "maaya_session" && session ? { value: session } : undefined) }) }));

beforeEach(setUpServer);
afterEach(() => void vi.restoreAllMocks());

it("knows a sample person and somebody new, with one read", async () => {
  const sample = await startSession(getDeps(), "sample_beginner");
  session = seal({ uid: sample.userId });
  const read = vi.spyOn(getStores().store, "read");
  expect(await visitor()).toEqual({
    place: "/app/home", owner: ownerOf({ kind: "user", userId: sample.userId }), name: "Asha", timeZone: "Asia/Kolkata", isDemo: true, hasAccount: false, wantsHandsFree: false,
  });
  expect(read).toHaveBeenCalledTimes(1);
  session = seal({ uid: (await startSession(getDeps(), "fresh_start")).userId });
  expect(await visitor()).toMatchObject({ place: "/app/onboarding", name: "", isDemo: false });
});

it("is nobody without a session, with a broken one, or when the person is gone", async () => {
  for (const cookie of [undefined, "broken", seal({ uid: "3f0c4a52-5f0e-4a53-9d5e-0d6f3c1b7a11" })]) {
    session = cookie;
    expect(await visitor()).toBeNull();
  }
});
