/** A block that shows a text as it is, also when the text has such blocks itself. */
export function block(text: string, kind = "text"): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([marks]) => marks.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${kind}\n${text}\n${fence}`;
}

const cell = (text: string): string => text.replace(/</g, "&lt;").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

export const table = (head: string[], rows: string[][]): string =>
  [head, head.map(() => "---"), ...rows].map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n");
