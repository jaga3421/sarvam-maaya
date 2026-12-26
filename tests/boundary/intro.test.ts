import { expect, it } from "vitest";
import { read, repoFiles } from "./files";
import { inspect } from "./rules";

// The intro page stays neutral until launch: it leads to the sign-in page, and says nothing about what is behind it. Everything it shows or sends is in these files.
const isIntro = (path: string) =>
  ["src/app/page.tsx", "src/app/layout.tsx", "src/app/opengraph-image.alt.txt"].includes(path) ||
  path.startsWith("src/components/landing/");

const FORBIDDEN = /\bcall(?:s|ed|ing)?\b|\bvoice|\bcamera|sarvam|\bsample (?:data|person|people)|["'`]\/app\b/gi;

/** The site's own address has the word in it. That one is allowed. */
const forbiddenIn = (text: string) => text.replaceAll("https://sarvam-maaya.vercel.app", "").match(FORBIDDEN) ?? [];

it("says nothing about the product and links to nothing behind the sign-in", () => {
  const files = repoFiles().filter(isIntro);
  expect(files).toEqual(expect.arrayContaining(["src/app/page.tsx", "src/app/layout.tsx"]));
  expect(files.flatMap((path) => forbiddenIn(read(path)).map((word) => `${path}: ${word}`))).toEqual([]);
});

it("the page is built only from src/components/landing", () => {
  const imports = inspect("app/page.tsx", read("src/app/page.tsx")).imports;
  expect(imports.filter((specifier) => !specifier?.startsWith("@/components/landing/"))).toEqual([]);
});

it.each(["We call you", "Voice coach", "Your camera", "Powered by Sarvam AI", "Uses sample data", `href="/app/home"`])(
  "the check refuses: %s",
  (text) => expect(forbiddenIn(text)).not.toEqual([]),
);
