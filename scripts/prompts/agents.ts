import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { block, table } from "./text";

// The voice agents. Their texts live in the dashboard at Sarvam, where a person pastes them. The files in agents/ are
// the originals, and dashboard.json says which of them the live version was made from.

export const AGENTS = ["pre-workout", "post-workout", "anytime"] as const;
export type AgentName = (typeof AGENTS)[number];
interface Live { version: number; instructions_sha256: string; checked: string }
/** Null in every place until somebody has made the agent there. */
export type Dashboard = (Live | { [Name in keyof Live]: null }) & { settings: Record<string, string> };
interface Tool {
  name: string; when: string; description: string; curl: string; filled_by_the_agent: Record<string, string>;
  max_wait_seconds?: number; response_template?: string; if_it_fails?: string;
}

const ABOUT: Record<AgentName, { why: string; when: string }> = {
  "pre-workout": { why: "The coach who calls before a workout. Settles the time, and gives a form point, a food idea and a warm-up idea.", when: "When somebody answers the call before a workout and a live call is possible." },
  "anytime": { why: "The coach for a live talk at any time. The person begins it and leads. She answers, and can move or skip the workout.", when: "When somebody taps \"Call live\" in the chat. Without this agent there is no such button." },
  "post-workout": { why: "The coach who calls after a workout. Asks how it went, and says what comes next.", when: "When somebody answers the call after a workout and a live call is possible." },
};

const path = (agent: AgentName, file: string): string => `agents/${agent}/${file}`;
const read = (agent: AgentName, file: string): string => readFileSync(path(agent, file), "utf8");

/** The dashboard keeps the text without its last line break, so that is what is counted. */
export const fingerprint = (instructions: string): string => createHash("sha256").update(instructions.trim()).digest("hex");

/** Remembers that the text of now is live as this version. The settings stay as they were read last. */
export function recordVersion(agent: AgentName, version: number, today: string): void {
  const old = JSON.parse(read(agent, "dashboard.json")) as Dashboard;
  const next: Dashboard = { ...old, version, instructions_sha256: fingerprint(read(agent, "instructions.md")), checked: today };
  writeFileSync(path(agent, "dashboard.json"), `${JSON.stringify(next, null, 2)}\n`);
}

/** The rows of the first table under a heading of settings.md, without the heads. */
function rowsUnder(settings: string, heading: string): string[][] {
  const part = settings.split(`\n${heading}\n`)[1]?.split(/\n#{2,3} /)[0] ?? "";
  const rows = part.split("\n").filter((line) => line.startsWith("|")).slice(2).map((line) => line.slice(1, -1).split("|").map((cell) => cell.trim()));
  if (rows.length === 0) throw new Error(`settings.md has no table under "${heading}"`);
  return rows;
}

/** The other agents name only what differs from the first. */
function settingsOf(agent: AgentName): string[][] {
  const own = rowsUnder(read(agent, "settings.md"), "## 5. Settings");
  if (agent === "pre-workout") return own;
  const first = settingsOf("pre-workout").map((row) => own.find(([name]) => name === row[0]) ?? row);
  return [...first, ...own.filter(([name]) => !first.some((row) => row[0] === name))];
}

/** What the request holds, without its address and its secret. */
const toolTable = (tools: Tool[]): string => tools.map((tool) => [
  `**\`${tool.name}\`** (${tool.when === "on_end" ? "runs by itself when the call is over" : "the agent decides during the call"})`,
  table(["Part", "Text"], [
    ["Description", tool.description], ...Object.entries(tool.filled_by_the_agent).map(([name, text]) => [`The agent fills in \`${name}\``, text]),
    ...(tool.max_wait_seconds ? [["Longest wait", `${tool.max_wait_seconds} seconds`]] : []),
    ...(tool.response_template ? [["How our answer reaches the agent", tool.response_template]] : []), ...(tool.if_it_fails ? [["If it fails", tool.if_it_fails]] : []),
  ]),
].join("\n\n")).join("\n\n");

export function sayMatch({ version, instructions_sha256: live }: Pick<Live, "version" | "instructions_sha256">, own: string): string {
  return live === own ? `Yes. Version ${version} was made from the text below.`
    : `**No. The dashboard still has another text than the one below.** Paste it there and commit a new version.`;
}

export function agentPart(agent: AgentName): string {
  const [instructions, settings] = [read(agent, "instructions.md"), read(agent, "settings.md")];
  const dashboard = JSON.parse(read(agent, "dashboard.json")) as Dashboard;
  const { tools } = JSON.parse(read(agent, "tools.json")) as { tools: Tool[] };
  const greeting = /\*\*Greeting:\*\* `([^`]+)`/.exec(settings)?.[1];
  if (!greeting) throw new Error(`${path(agent, "settings.md")} has no greeting`);
  const own = fingerprint(instructions);
  return [
    `### The ${agent} agent`,
    [`- **What it is for:** ${ABOUT[agent].why}`, `- **When it runs:** ${ABOUT[agent].when}`,
      "- **What is filled in:** the `{{names}}`. Their values come from our app, see \"What the voice agent knows at the start of a call\".",
      "- **What comes back:** a conversation, the tools it uses, and the notes in \"What it notes down\". Our code checks every value of a tool and every note before it saves anything.",
      `- **Files:** ${["instructions.md", "settings.md", "tools.json", "dashboard.json"].map((file) => `\`${path(agent, file)}\``).join(", ")}`].join("\n"),
    table(["The live version", ""], dashboard.version === null ? [
      ["Version in the dashboard", `None yet. A person has to make this agent first, see \`${path(agent, "settings.md")}\``], ["SHA-256 of the instructions below", `\`${own}\``],
    ] : [
      ["Version in the dashboard", String(dashboard.version)], ["SHA-256 of its instructions", `\`${dashboard.instructions_sha256}\``],
      ["SHA-256 of the instructions below", `\`${own}\``], ["The same?", sayMatch(dashboard, own)], ["Last looked at", dashboard.checked],
    ]),
    "**Greeting.** Our app sends its own greeting for each call. This one is only for a call without it.", block(greeting),
    "**Instructions**", block(instructions.trim(), "markdown"),
    "**What it is told** (the values that count when our app sends none)", table(["Variable", "Without a value"], rowsUnder(settings, "### Input variables")),
    "`call_token` is a key for the tools, and is kept out of the model's sight.",
    "**What it notes down**", table(["Variable", "Kind", "Values", "What the model is asked"], rowsUnder(settings, "### Output variables")),
    "**Tools**", toolTable(tools),
    "**Settings we want**", table(["Setting", "Value"], settingsOf(agent)),
    ...(Object.keys(dashboard.settings).length === 0 ? [] : [`**Settings seen in the dashboard** on ${dashboard.checked}`, table(["Setting", "Value"], Object.entries(dashboard.settings))]),
  ].join("\n\n");
}
