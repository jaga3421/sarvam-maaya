import { expect, it, vi } from "vitest";
import { main } from "../../scripts/sarvam-check";

const KEY = "test-key-not-real";
const AGENT = { SARVAM_ORG_ID: "org-1", SARVAM_WORKSPACE_ID: "space-1", SARVAM_PRE_AGENT_ID: "agent-1", SARVAM_PRE_AGENT_VERSION: "4" };

async function run(env: Record<string, string>, answer: (address: string) => Response | Promise<Response>) {
  const mock = vi.fn<typeof fetch>(async (input) => answer(String(input)));
  vi.stubGlobal("fetch", mock);
  const lines: string[] = [];
  const code = await main(env, (line) => lines.push(line));
  return { code, text: lines.join("\n"), mock };
}
const good = (address: string) =>
  address.includes("text-to-speech") ? Response.json({ audios: [Buffer.alloc(3_000, 7).toString("base64")] })
    : address.includes("systemone") ? Response.json({ answers: { pain: { type: "noul", noul: 0.93 } } })
      : Response.json({ url: "wss://voice.sarvam.ai/secret-link", reference_id: "secret-reference" });

it("asks every product twice, and prints no key, link or reply", async () => {
  const { code, text } = await run({ sarvam_key: KEY, ...AGENT }, good);
  expect(code).toBe(0);
  for (const product of ["Text to Speech", "Voice agent link", "Prism (pain)"]) {
    expect(text.match(new RegExp(`^${product.replace(/[()]/g, "\\$&")} +200 +\\d+ ms +pass$`, "gm"))).toHaveLength(2);
  }
  expect(text).not.toMatch(/secret|test-key|wss?:|https|agent-1|0\.93/);
});

it("a missing agent is not set up, and never a pass", async () => {
  const { code, text } = await run({ SARVAM_API_KEY: KEY }, good);
  expect(text).toMatch(/^Voice agent link +- +- +not set up$/m);
  expect(text).toContain("1 not set up");
  expect(code).toBe(0);
});

it("without a key nothing is asked, and that is no success", async () => {
  const { code, text, mock } = await run({}, good);
  expect([code, mock.mock.calls.length]).toEqual([1, 0]);
  expect(text).toContain("0 passed, 0 failed, 3 not set up");
});

it("a wrong key and a lost connection fail with the reason", async () => {
  const refused = await run({ SARVAM_API_KEY: KEY }, () => Response.json({ error: { message: `bad ${KEY}` } }, { status: 403 }));
  expect(refused.code).toBe(1);
  expect(refused.text).toMatch(/^Text to Speech +403 +\d+ ms +FAIL$/m);
  expect(refused.text).not.toContain(KEY);
  const lost = await run({ SARVAM_API_KEY: KEY }, () => Promise.reject(new TypeError(`no way to ${KEY}`)));
  expect(lost.text).toMatch(/^Text to Speech +TypeError +\d+ ms +FAIL$/m);
  expect(lost.text).not.toContain(KEY);
});

it("a link to a host that our pages may not reach is no pass", async () => {
  const { code, text } = await run({ SARVAM_API_KEY: KEY, ...AGENT }, (address) =>
    address.includes("app-runtime") ? Response.json({ url: "wss://voice.test/secret-link", reference_id: "r" }) : good(address));
  expect(code).toBe(1);
  expect(text).toMatch(/^Voice agent link +200 +\d+ ms +FAIL$/m);
});
