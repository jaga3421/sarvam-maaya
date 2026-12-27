import { expect, it } from "vitest";
import { read, repoFiles } from "./files";

const KINDS: [kind: string, pattern: RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["signed token", /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/],
  ["service key", /\b(?:sk|sb_secret|ghp|gho|ghs|github_pat|xox[abp]|vcp|vercel_blob_rw)[_-][A-Za-z0-9_-]{16,}/],
  ["cloud key", /\b(?:AKIA[A-Z0-9]{16}|AIza[\w-]{35})\b/],
  ["password in an address", /\b[a-z][a-z0-9+]*:\/\/[^\s:/@"'`]*:[^\s:/@"'`${}]{6,}@/],
  // A long value given to a name such as SESSION_SECRET, api_key or "token". Values that start with test- are made up.
  [
    "named secret",
    /(?:secret|token|password|passwd|api_?key|private_?key|sarvam_key)["']?\s*[:=]\s*["'`]?(?!test-)(?=[A-Za-z_+/=-]*\d)[A-Za-z0-9_+/=-]{20,}/i,
  ],
];

const BINARY = /\.(?:png|jpe?g|webp|gif|ico|woff2?|mp[34]|task|tflite|wasm)$/i;

// Every Android app carries the public key of its Firebase project, and Google does not treat it as a secret.
const RELEASED_APP = /^releases\/maaya-[\d.]+\.apk$/;

/** Gives the line and the kind, never the text that matched. */
function secretsIn(path: string, text: string): string[] {
  const kinds = KINDS.filter(([kind]) => !(kind === "cloud key" && RELEASED_APP.test(path)));
  return text
    .split("\n")
    .flatMap((line, i) => kinds.filter(([, pattern]) => pattern.test(line)).map(([kind]) => `${path}:${i + 1}: ${kind}`));
}

it("no file in the repo has a secret-looking string", () => {
  const files = repoFiles().filter((path) => !BINARY.test(path));
  expect(files).toContain("package.json");
  expect(files.flatMap((path) => secretsIn(path, read(path)))).toEqual([]);
});

it("no env file is in the repo, and the example has names only", () => {
  const envFiles = repoFiles().filter((path) => /(?:^|\/)\.env/.test(path));
  expect(envFiles).toEqual([".env.example"]);
  const lines = read(".env.example").split("\n").filter((line) => line && !line.startsWith("#"));
  expect(lines.filter((line) => !/^\w+=$/.test(line)).length).toBe(0);
});

// Built in pieces, so that this file does not match its own check.
const random = "a8Kd93LsPq02".repeat(3);
it.each([
  ["private key", ["-----BEGIN", "PRIVATE KEY-----"].join(" ")],
  ["signed token", `eyJ${random}.${random}.${random}`],
  ["service key", ["sk", random].join("_")],
  ["password in an address", ["postgres://user", `${random}@db.test`].join(":")],
  ["named secret", ["SESSION_SECRET", random].join("=")],
  ["named secret", ["apiKey", ` "${random}"`].join(":")],
])("the check finds a %s and does not repeat it", (kind, text) => {
  const found = secretsIn("a.ts", text);
  expect(found).toContain(`a.ts:1: ${kind}`);
  expect(found.join()).not.toContain(random);
});

it("only a released Android app may hold a cloud key, and nothing else that is secret", () => {
  const cloudKey = `AIza${random.slice(0, 35)}`;
  const serviceKey = ["sk", random].join("_");
  expect(secretsIn("releases/maaya-1.0.apk", cloudKey)).toEqual([]);
  expect(secretsIn("releases/maaya-1.0.apk", serviceKey)).toEqual(["releases/maaya-1.0.apk:1: service key"]);
  expect(secretsIn("releases/README.md", cloudKey)).toEqual(["releases/README.md:1: cloud key"]);
  expect(secretsIn("android/app/google-services.json", cloudKey)).toHaveLength(1);
});
