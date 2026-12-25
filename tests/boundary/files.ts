import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** Files in git, and new files that git does not ignore. Local env files are ignored, so they are never opened. */
export function repoFiles(): string[] {
  const list = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"], {
    cwd: root,
    encoding: "utf8",
  });
  const deleted = execFileSync("git", ["ls-files", "-z", "--deleted"], { cwd: root, encoding: "utf8" }).split("\0");
  return list.split("\0").filter((path) => path && !deleted.includes(path));
}

export const read = (path: string): string => readFileSync(`${root}/${path}`, "utf8");
