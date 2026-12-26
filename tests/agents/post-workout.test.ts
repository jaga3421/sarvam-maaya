import { expect, it } from "vitest";
import { buildFacts, STOPPED } from "@/domain/facts";
import { LINES } from "@/domain/script/lines";
import { readPain, readUpdate } from "@/domain/voice-tools";
import type { Call } from "@/domain/types";
import { buildPersona } from "@/dummy/personas";
import { read } from "../boundary/files";

// As for the first agent: these files are pasted by hand, so they must agree with each other and with the app.

const file = (agent: "pre" | "post", name: string) => read(`agents/${agent}-workout/${name}`);
const instructions = file("post", "instructions.md");
const settings = file("post", "settings.md");
interface Tool { name: string; curl: string; filled_by_the_agent: Record<string, string> }
const toolsOf = (agent: "pre" | "post") => (JSON.parse(file(agent, "tools.json")) as { tools: Tool[] }).tools;
const tools = toolsOf("post");
const bodyOf = ({ curl }: Tool) => JSON.parse(curl.match(/ -d '(.*)'$/)![1]!) as Record<string, string>;
const listed = (from: string, to: string) => [...settings.split(from)[1]!.split(to)[0]!.matchAll(/^\| `(\w+)` \|/gm)].map((match) => match[1]!).sort();

const ctx = { now: "2026-12-26T03:30:00.000Z", newId: () => crypto.randomUUID() };
const doc = buildPersona("sample_beginner", ctx);
const facts = Object.keys(buildFacts(doc, ctx, { kind: "post_workout", workoutId: doc.workouts[0]!.id } as Call)).sort();

it("the instructions and the guide know exactly the facts that the app sends", () => {
  const named = [...new Set([...instructions.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]!))].sort();
  expect(named).toEqual(facts);
  expect(listed("### Input variables", "### Output variables")).toEqual([...facts, "call_token"].sort());
});

it("the rules on pain and the limits are the same as in the first call, word for word", () => {
  const rules = (text: string) => text.slice(text.indexOf("# Pain"));
  expect(rules(instructions)).toBe(rules(file("pre", "instructions.md")));
  expect(rules(instructions)).toContain("Never name a condition");
});

it("after a workout that pain ended, the coach says what the script says, and asks only how they feel", () => {
  const part = instructions.split(`# The call, if the status is "${STOPPED}"\n`)[1]?.split("\n# ")[0];
  const [, sentence] = LINES.stopped("Asha").split(/(?<=[.?]) /);
  expect(part).toContain(`Say "${sentence}"`);
  expect(part).toContain("Ask how they feel now.");
  expect(part).toContain("Do not say well done");
  expect(part).toContain("do not ask why they stopped or what got in the way");
  expect(part).not.toMatch(/\{\{/);
});

it("every tool that is named exists, at the address and with the secret of the first agent", () => {
  const named = [...instructions.matchAll(/tool:(\w+)/g)].map((match) => match[1]!);
  expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(named));
  const head = ({ name, curl }: Tool) => [name, curl.split(" -d ")[0]];
  const own = tools.find(({ name }) => name === "save_and_advise")!;
  expect(tools.filter((tool) => tool !== own).map(head)).toEqual(toolsOf("pre").map(head));
  expect(own.curl).toContain(tools[0]!.curl.split(" -d ")[0]!.replace("update-workout", "save-and-advise"));
});

it("the bodies hold just the fields that the app reads", () => {
  const [update, pain, advise, ended] = tools.map(bodyOf);
  expect(Object.keys(update!)).toEqual(["call_token", "action", "day", "time", "in_minutes"]);
  expect(readUpdate(update!)).toEqual({ decision: { action: "move", to: { day: "tomorrow" } } });
  expect(pain).toEqual({ call_token: "{{call_token}}", area: "other", urgent: "no" });
  expect(readPain(pain!)).toEqual({ area: "other", urgent: false });
  expect(advise).toEqual({ call_token: "{{call_token}}", sets_and_reps: "", feeling: "" });
  const { call_token, interaction_id: _, seconds: __, ...told } = ended!;
  expect(call_token).toBe("{{call_token}}");
  expect(told).toEqual({ felt: "{{felt}}", pain_area: "{{pain_area}}", question: "{{question}}" });
  expect(Object.keys(told).sort()).toEqual(listed("### Output variables", "## 4."));
});

// The dashboard takes a full stop or a colon after the name as a part of it. Then it finds no such tool, and saves nothing.
it("a space follows the name of every tool", () => expect(instructions).not.toMatch(/tool:\w+(?![\w ])/));
