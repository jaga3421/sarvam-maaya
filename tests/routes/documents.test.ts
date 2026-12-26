import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DocumentTest } from "@/contracts/documents";
import type { ErrorBody } from "@/contracts/errors";
import { seal } from "@/server/cookies";
import { inviteMark } from "@/server/invite";
import { lines, ORIGIN, post, setUpServer } from "./setup";

beforeEach(setUpServer);
afterEach(() => vi.restoreAllMocks());

const none = { params: Promise.resolve({}) };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const code = async (response: Response) => ((await response.json()) as ErrorBody).error.code;
const invite = () => `maaya_invite=${seal({ inv: inviteMark() })}`;

async function person(persona = "sample_beginner") {
  const { POST: enter } = await import("@/app/api/v1/session/route");
  const response = await enter(post("/api/v1/session", { persona }, { cookie: invite() }), none);
  return response.headers.get("set-cookie")!.split(";")[0]!;
}

it("the test page reads a page with the lab open, an invite and a session, and logs nothing of it", async () => {
  const send = (cookie: string, { kind = "measurements", type = "image/png", body = PNG as BodyInit } = {}) =>
    new Request(`${ORIGIN}/api/v1/lab/document?kind=${kind}`, { method: "POST", headers: { origin: ORIGIN, "content-type": type, cookie }, body });
  const session = await person();
  const closed = (await import("@/app/api/v1/lab/document/route")).POST;
  expect(await code(await closed(send(`${session}; ${invite()}`), none))).toBe("NOT_FOUND");

  vi.stubEnv("LAB_ENABLED", "1");
  vi.resetModules();
  const lab = (await import("@/app/api/v1/lab/document/route")).POST;
  const both = `${session}; ${invite()}`;
  expect(await code(await lab(send(session), none))).toBe("NOT_FOUND");
  expect(await code(await lab(send(invite()), none))).toBe("NOT_SIGNED_IN");
  expect(await code(await lab(send(both, { kind: "x" }), none))).toBe("INVALID_INPUT");
  expect(await code(await lab(send(both, { type: "image/jpeg" }), none))).toBe("UNSUPPORTED_MEDIA");
  expect(await code(await lab(send(both, { body: "<svg>" }), none))).toBe("UNSUPPORTED_MEDIA");

  const reply = (await (await lab(send(both), none)).json()) as DocumentTest;
  expect(reply.reply).toMatchObject({ state: "done", draft: { kind: "measurements", waistCm: { value: 82, check: false } } });
  const plan = (await (await lab(send(both, { kind: "plan" }), none)).json()) as DocumentTest;
  expect(plan.reply).toMatchObject({ state: "done", draft: { kind: "plan", days: [{ label: "Day 1" }] } });
  expect(JSON.stringify(lines())).not.toMatch(/168 cm|heightCm|64\.5|Pushups|Skipping/i);
});
