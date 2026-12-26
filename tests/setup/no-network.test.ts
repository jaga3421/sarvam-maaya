import { get } from "node:https";
import { expect, it } from "vitest";
import { takeNetworkAttempts } from "./no-network";

it("blocks fetch", async () => {
  await expect(fetch("https://example.com")).rejects.toThrow("Network is blocked in tests");
  expect(takeNetworkAttempts()).toEqual(["fetch"]);
});

it("blocks packages that open their own connection", () => {
  expect(() => get("https://example.com")).toThrow("Network is blocked in tests");
  expect(takeNetworkAttempts()).toEqual(["socket"]);
});

it("has no Sarvam key", () => {
  expect(process.env.SARVAM_API_KEY ?? process.env.sarvam_key ?? process.env.SARVAM_VOICE_API_KEY ?? process.env.sarvam_voice_key).toBeUndefined();
});
