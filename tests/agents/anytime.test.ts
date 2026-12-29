import { expect, it } from "vitest";
import { readPain, readUpdate } from "@/domain/voice-tools";
import { SAMPLE_TICKET } from "@/features/lab/sample-ticket";
import { read } from "../boundary/files";

// As for the other agents: these files are pasted by hand, so they must agree with each other and with the app.

const file = (agent: "anytime" | "pre-workout", name: string) => read(`agents/${agent}/${name}`);
const instructions = file("anytime", "instructions.md");
const settings = file("anytime", "settings.md");
interface Tool { name: string; curl: string; filled_by_the_agent: Record<string, string> }
const toolsOf = (agent: "anytime" | "pre-workout") => (JSON.parse(file(agent, "tools.json")) as { tools: Tool[] }).tools;
const tools = toolsOf("anytime");
const bodyOf = ({ curl }: Tool) => JSON.parse(curl.match(/ -d '(.*)'$/)![1]!) as Record<string, string>;
const listed = (from: string, to: string) => [...settings.split(from)[1]!.split(to)[0]!.matchAll(/^\| `(\w+)` \|/gm)].map((match) => match[1]!).sort();
/** The live talk gets the facts of the first call. */
const facts = Object.keys(SAMPLE_TICKET.agent.variables).sort();

it("the instructions and the guide know exactly the facts that the app sends", () => {
  expect([...new Set([...instructions.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]!))].sort()).toEqual(facts);
  expect(listed("### Input variables", "### Output variables")).toEqual([...facts, "call_token"].sort());
});

it("the rules on pain and the limits are the same as in the first call, word for word", () => {
  const rules = (text: string) => text.slice(text.indexOf("# Pain"));
  expect(rules(instructions)).toBe(rules(file("pre-workout", "instructions.md")));
  expect(rules(instructions)).toContain("Never name a condition");
});

it("every tool that is named exists, at the address and with the secret of the first agent", () => {
  const head = ({ name, curl }: Tool) => [name, curl.split(" -d ")[0]];
  expect(tools.map(head)).toEqual(toolsOf("pre-workout").map(head));
  expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining([...instructions.matchAll(/tool:(\w+)/g)].map((match) => match[1]!)));
  // The dashboard takes a full stop or a colon after the name as a part of it.
  expect(instructions).not.toMatch(/tool:\w+(?![\w ])/);
});

it("the bodies hold just the fields that the app reads", () => {
  const [update, pain, ended] = tools.map(bodyOf);
  expect(Object.keys(update!)).toEqual(["call_token", "action", "day", "time", "in_minutes"]);
  expect(readUpdate(update!)).toEqual({ decision: { action: "confirm" } });
  expect(readPain(pain!)).toEqual({ area: "other", urgent: false });
  const { call_token: _, interaction_id: __, seconds: ___, ...told } = ended!;
  expect(told).toEqual({ decision: "{{decision}}", feeling: "{{feeling}}", pain_area: "{{pain_area}}" });
  expect(Object.keys(told)).toEqual(listed("### Output variables", "## 4."));
});
