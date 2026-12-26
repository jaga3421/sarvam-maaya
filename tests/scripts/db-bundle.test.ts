import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BUNDLE, bundle } from "../../scripts/db-bundle.mjs";

it("the file for the SQL editor is up to date with the migrations", () => {
  expect(readFileSync(BUNDLE, "utf8"), "run pnpm db:bundle").toBe(bundle());
});
