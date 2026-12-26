import { readdirSync, readFileSync } from "node:fs";
import { env, VOICE } from "../../playwright.config";
import { expect, test } from "./test";

// Everything in .next/static can be read by anyone. A server name there would mean that server code got into a script.
const files = () => readdirSync(".next/static", { recursive: true, encoding: "utf8" })
  .filter((path) => /\.(?:js|css|map|json)$/.test(path)).map((path) => [path, readFileSync(`.next/static/${path}`, "utf8")] as const);

test("no public file names a server setting", () => {
  // Names of one word, such as RING, are also ordinary words.
  const names = readFileSync(".env.example", "utf8").split("\n").map((line) => line.split("=")[0]!)
    .filter((name) => /^\w+_\w+$/.test(name) && !name.startsWith("NEXT_PUBLIC_"));
  expect(names).toEqual(expect.arrayContaining(["SESSION_SECRET", "INVITE_CODE", "SARVAM_API_KEY", "VOICE_HOOK_SECRET", "VAPID_PRIVATE_KEY"]));
  const pattern = new RegExp(`\\b(?:${[...names, "sarvam_key", "sarvam_voice_key"].join("|")})\\b`);
  const all = files();
  expect(all.length).toBeGreaterThan(0);
  expect(all.flatMap(([path, text]) => text.match(pattern)?.map((name) => `${path}: ${name}`) ?? [])).toEqual([]);
});

test("no public file holds a secret, and the public key is there, so the search would find one", () => {
  const { SESSION_SECRET, INVITE_CODE, VAPID_PRIVATE_KEY, NEXT_PUBLIC_VAPID_PUBLIC_KEY } = env;
  const all = files();
  const holds = (value: string) => all.filter(([, text]) => text.includes(value)).map(([path]) => path);
  expect(holds(NEXT_PUBLIC_VAPID_PUBLIC_KEY)).not.toEqual([]);
  for (const value of [SESSION_SECRET, INVITE_CODE, VAPID_PRIVATE_KEY, VOICE.hookSecret]) expect(value.length).toBeGreaterThan(8);
  expect([SESSION_SECRET, INVITE_CODE, VAPID_PRIVATE_KEY, VOICE.hookSecret].flatMap(holds)).toEqual([]);
});
