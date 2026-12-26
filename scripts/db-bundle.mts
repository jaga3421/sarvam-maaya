import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// `pnpm db:bundle` puts the migrations into one file, for the SQL editor of a new project.
// It runs as a whole or not at all, so running it a second time by mistake changes nothing.

const folder = new URL("../supabase/", import.meta.url);
export const BUNDLE = new URL("setup.sql", folder);

export function bundle(): string {
  const names = readdirSync(new URL("migrations/", folder)).filter((name) => name.endsWith(".sql")).sort();
  const parts = names.map((name) => `-- ${name}\n${readFileSync(new URL(`migrations/${name}`, folder), "utf8").trim()}\n`);
  return ["-- Made by `pnpm db:bundle` from supabase/migrations. Do not edit it.\n", "begin;\n", ...parts, "commit;\n"].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(BUNDLE, bundle());
