import { parseAst } from "vitest/node";
import { describe, expect, it } from "vitest";
import { AGENTS, fingerprint, sayMatch } from "../../scripts/prompts/agents";
import { BY_HAND, PROMPTS } from "../../scripts/prompts/in-code";
import { block, table } from "../../scripts/prompts/text";
import { buildPage, main } from "../../scripts/prompts";
import { read, repoFiles } from "../boundary/files";

const HELP = "Run `pnpm prompts`, read what changed in PROMPTS.md, and commit it together with your change.";
const LIST_IT = "Something new is sent to a model, or a place that sent something is gone. Bring the list in scripts/prompts/in-code.ts up to date, then run `pnpm prompts`.";

it("PROMPTS.md is what the sources give", async () => {
  // Compared outside of expect, because the difference of two whole pages helps nobody.
  const isSame = (await buildPage()) === read("PROMPTS.md");
  expect(isSame, `PROMPTS.md is out of date. ${HELP}`).toBe(true);
});

/** The one method of each port behind which a model answers. "start" is a common word, so there the reader is looked for. */
const ASKS = ["ask", "listen", "hear", "signsIn", "speak", "translate"];
/** The same words for something else: the voice of the browser itself, and the request of the page to our own server. */
const NO_MODEL = ["src/features/live/useCall.ts speak", "src/live/say.ts speak"];
type Node = { type: string } & Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && typeof (value as Node).type === "string";
const nameOf = (node: unknown): string => (isNode(node) ? String(node.type === "MemberExpression" ? nameOf(node.property) : node.name) : "");

/** Every place in a file that sends something to a model, such as `src/services/advice.ts ask "advice"`. */
function placesIn(path: string, source: string): string[] {
  const places: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!isNode(value)) return;
    const callee = value.callee as Node | undefined;
    if (value.type === "NewExpression" && nameOf(callee) === "ConversationAgent") places.push(`${path} new ConversationAgent`);
    if (value.type === "CallExpression" && nameOf(callee) === "sarvamTranslate") places.push(`${path} sarvamTranslate`);
    if (value.type === "CallExpression" && callee?.type === "MemberExpression") {
      const method = nameOf(callee);
      if (ASKS.includes(method) || (method === "start" && nameOf(callee.object) === "reader")) {
        const [first] = value.arguments as Node[];
        const job = (first?.properties as Node[] | undefined)?.find(({ key }) => nameOf(key) === "job")?.value as Node | undefined;
        places.push(`${path} ${method}${job ? ` ${JSON.stringify(job.value)}` : ""}`);
      }
    }
    Object.values(value).forEach(visit);
  };
  visit((parseAst(source, { lang: path.endsWith("x") ? "tsx" : "ts" }) as unknown as Node).body);
  return places;
}

const code = repoFiles().filter((path) => /^(?:src|scripts)\/.*\.[cm]?tsx?$/.test(path) && !path.startsWith("scripts/prompts"));

it("every place that sends something to a model is listed", () => {
  const found = code.flatMap((path) => placesIn(path, read(path))).filter((place) => !NO_MODEL.includes(place));
  const listed = [...PROMPTS, ...BY_HAND].flatMap(({ places }) => places);
  expect(found.toSorted(), LIST_IT).toEqual(listed.toSorted());
});

it("nothing talks to a model past the listed adapters", () => {
  // These two carry no prompt: one gets the address of a call, the other the notes of the agent after it.
  const silent = ["src/adapters/sarvam/voice-link.ts", "src/adapters/sarvam/voice-results.ts"];
  const adapters = ["dictate", "documents", "hearing", "language-model", "pain-sense", "speech", "translate"].map((name) => `src/adapters/sarvam/${name}.ts`);
  const talking = code.filter((path) => /\b(?:api|apps)\.sarvam\.ai|openai|anthropic|generativelanguage|openrouter|groq|mistral|cohere|huggingface|elevenlabs|deepgram/i.test(read(path)));
  expect(talking.toSorted(), LIST_IT).toEqual([...adapters, ...silent].toSorted());
  const withPackage = code.filter((path) => read(path).includes("@sarvam/voice-agents-sdk"));
  expect(withPackage, LIST_IT).toEqual(["src/live/engines/voice-agent.ts"]);
});

it("names only files that exist", () => {
  const files = repoFiles();
  for (const { files: named, name } of PROMPTS) for (const file of named) expect(files, `${name} names ${file}`).toContain(file);
});

describe("the search for places", () => {
  it.each([
    [`await deps.model.ask({ job: "new-idea", rules, input });`, ["a.ts ask \"new-idea\""]], [`model.ask(question)`, ["a.ts ask"]],
    [`deps.reader.start(file, kind, "en-IN"); recorder.start();`, ["a.ts start"]], [`new sdk.ConversationAgent({})`, ["a.ts new ConversationAgent"]],
    [`deps.hearing.hear(audio, []); deps.hearing.hear(audio, []);`, ["a.ts hear", "a.ts hear"]], [`// model.ask(question)\nconst ask = "ask";`, []],
  ])("%s", (source, places) => expect(placesIn("a.ts", source)).toEqual(places));
});

describe("the version in the dashboard", () => {
  it("counts the text as the dashboard keeps it, without the last line break", () => expect(fingerprint("Be kind.\n")).toBe(fingerprint("Be kind.")));
  it("says so when the text here is another one", () => {
    const live = { version: 2, instructions_sha256: fingerprint("Be kind.") };
    expect(sayMatch(live, fingerprint("Be kind.\n"))).toMatch(/^Yes/);
    expect(sayMatch(live, fingerprint("Be strict."))).toMatch(/No\. The dashboard still has another text/);
  });
  it.each([[["pre-workout"]], [["pre-workout", "latest"]], [["someone", "3"]], [["pre-workout", "3", "4"]]])("refuses %j and writes nothing", async (args) => {
    const lines: string[] = [];
    expect(await main({}, (line) => lines.push(line), args)).toBe(1);
    expect(lines.join()).toContain("pnpm prompts pre-workout 3");
  });
});

it("keeps out what does not belong in a public file", () => {
  const page = read("PROMPTS.md");
  expect(AGENTS.every((agent) => page.includes(`### The ${agent} agent`))).toBe(true);
  expect(page).not.toMatch(/\/Users\/|\/home\/|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}|wss:|no-key|Bearer/i);
});

it("shows a text with marks of its own, and a table cell with a line in it", () => {
  expect(block("a\n```\nb")).toBe("````text\na\n```\nb\n````");
  expect(table(["A"], [["x | <y>\nz"]])).toBe("| A |\n| --- |\n| x \\| &lt;y> z |");
});
