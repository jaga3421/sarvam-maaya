import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

it("has an Android app of the same version as the web app", () => {
  const name = `maaya-${version}.apk`;
  const sum = createHash("sha256").update(readFileSync(`releases/${name}`)).digest("hex");
  expect(readFileSync(`releases/${name}.sha256`, "utf8").trim(), "Run `pnpm release:android` after a new version in package.json.").toBe(`${sum}  ${name}`);
});
