import { expect, it } from "vitest";
import { SAMPLE_TICKET } from "@/features/lab/sample-ticket";
import { read } from "../boundary/files";

// The dashboard is filled in by hand from these files, so they must agree with each other and with the app.

const FOLDER = "agents/pre-workout";
const instructions = read(`${FOLDER}/instructions.md`);
const settings = read(`${FOLDER}/settings.md`);
const { tools } = JSON.parse(read(`${FOLDER}/tools.json`)) as {
  tools: { name: string; curl: string; filled_by_the_agent: Record<string, string> }[];
};
const namesIn = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]!);
const facts = Object.keys(SAMPLE_TICKET.agent.variables).sort();

it("the instructions use every fact once defined, and never the call token", () => {
  expect([...new Set(namesIn(instructions))].sort()).toEqual(facts);
});

it("the guide lists every input variable the app sends", () => {
  const table = settings.split("### Input variables")[1]!.split("### Output variables")[0]!;
  const listed = [...table.matchAll(/^\| `(\w+)` \|/gm)].map((match) => match[1]!);
  expect(listed.sort()).toEqual([...facts, "call_token"].sort());
});

it("every tool named in the instructions exists, and holds placeholders only", () => {
  const named = [...instructions.matchAll(/call tool:(\w+)/gi)].map((match) => match[1]!);
  expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(named));
  expect(tools.map((tool) => tool.name)).toEqual(["update_workout", "report_pain", "call_ended"]);
  for (const { curl, filled_by_the_agent } of tools) {
    expect(curl).toContain("https://YOUR_DOMAIN/api/hooks/voice/");
    expect(curl).toContain("Bearer YOUR_VOICE_HOOK_SECRET");
    const body = JSON.parse(curl.match(/ -d '(.*)'$/)![1]!) as Record<string, string>;
    expect(body.call_token).toBe("{{call_token}}");
    expect(Object.keys(body)).toEqual(expect.arrayContaining(Object.keys(filled_by_the_agent)));
  }
});
