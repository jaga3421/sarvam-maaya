import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeDocuments } from "@/adapters/sarvam/fake";
import { POST as consents } from "@/app/api/v1/consents/route";
import { POST as result } from "@/app/api/v1/documents/result/route";
import { POST as send } from "@/app/api/v1/documents/route";
import { GET as home } from "@/app/api/v1/home/route";
import { GET as profile } from "@/app/api/v1/profile/route";
import type { DocumentReply, DocumentSent, DocumentTest } from "@/contracts/documents";
import type { ErrorBody } from "@/contracts/errors";
import { LIMITS } from "@/domain/limits";
import { seal } from "@/server/cookies";
import { openTicket, sealTicket } from "@/server/document-ticket";
import { inviteMark } from "@/server/invite";
import { lines, ORIGIN, post, setUpServer } from "./setup";

beforeEach(setUpServer);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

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
  const page = (cookie: string, { kind = "measurements", type = "image/png", body = PNG as BodyInit } = {}) =>
    new Request(`${ORIGIN}/api/v1/lab/document?kind=${kind}`, { method: "POST", headers: { origin: ORIGIN, "content-type": type, cookie }, body });
  const session = await person();
  const closed = (await import("@/app/api/v1/lab/document/route")).POST;
  expect(await code(await closed(page(`${session}; ${invite()}`), none))).toBe("NOT_FOUND");

  vi.stubEnv("LAB_ENABLED", "1");
  vi.resetModules();
  const lab = (await import("@/app/api/v1/lab/document/route")).POST;
  const both = `${session}; ${invite()}`;
  expect(await code(await lab(page(session), none))).toBe("NOT_FOUND");
  expect(await code(await lab(page(invite()), none))).toBe("NOT_SIGNED_IN");
  expect(await code(await lab(page(both, { kind: "x" }), none))).toBe("INVALID_INPUT");
  expect(await code(await lab(page(both, { type: "image/jpeg" }), none))).toBe("UNSUPPORTED_MEDIA");
  expect(await code(await lab(page(both, { body: "<svg>" }), none))).toBe("UNSUPPORTED_MEDIA");

  const reply = (await (await lab(page(both), none)).json()) as DocumentTest;
  expect(reply.reply).toMatchObject({ state: "done", draft: { kind: "measurements", waistCm: { value: 82, check: false } } });
  const plan = (await (await lab(page(both, { kind: "plan" }), none)).json()) as DocumentTest;
  expect(plan.reply).toMatchObject({ state: "done", draft: { kind: "plan", days: [{ label: "Day 1" }] } });
  expect(JSON.stringify(lines())).not.toMatch(/168 cm|heightCm|64\.5|Pushups|Skipping/i);
});

const allow = async (cookie: string, granted = true) =>
  expect((await consents(post("/api/v1/consents", { kind: "documents", granted }, { cookie }), none)).status).toBe(200);
const upload = (cookie: string | null, { kind = "measurements", type = "image/png", body = PNG as BodyInit, address = "203.0.113.1" } = {}) =>
  send(new Request(`${ORIGIN}/api/v1/documents?kind=${kind}`, { method: "POST", headers: { origin: ORIGIN, "content-type": type, "x-real-ip": address, ...(cookie && { cookie }) }, body }), none);
const ask = (cookie: string, ticket: unknown) => result(post("/api/v1/documents/result", { ticket }, { cookie }), none);
const ticketOf = async (cookie: string, kind?: string) => {
  const response = await upload(cookie, { kind });
  expect(response.status).toBe(202);
  const sent = (await response.json()) as DocumentSent;
  expect(sent.waitMs).toBe(2_000);
  return sent.ticket;
};
const stored = async (cookie: string) => (await profile(new Request(`${ORIGIN}/api/v1/profile`, { headers: { cookie } }), none)).json();

it("sends nothing before the consent, and nothing after it is taken back", async () => {
  const start = vi.spyOn(fakeDocuments, "start");
  const cookie = await person();
  expect(await code(await upload(null))).toBe("NOT_SIGNED_IN");
  const refused = await upload(cookie);
  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: { code: "CONSENT_NEEDED", message: "Allow reading from photos first." } });
  await allow(cookie);
  const ticket = await ticketOf(cookie);
  await allow(cookie, false);
  expect(await code(await upload(cookie))).toBe("CONSENT_NEEDED");
  expect(start).toHaveBeenCalledTimes(1);

  // Also not for a page that was sent before, and nobody asks the service about it.
  const read = vi.spyOn(fakeDocuments, "read");
  const late = await ask(cookie, ticket);
  expect(late.status).toBe(403);
  expect(await late.json()).toEqual({ error: expect.objectContaining({ code: "CONSENT_NEEDED", message: "Allow reading from photos first." }) });
  expect(read).not.toHaveBeenCalled();
});

it("a consent taken back while the file comes in keeps the page from being read", async () => {
  const start = vi.spyOn(fakeDocuments, "start");
  const cookie = await person();
  await allow(cookie);
  const slow = new ReadableStream<Uint8Array>({ async pull(body) {
    await allow(cookie, false);
    body.enqueue(PNG);
    body.close();
  } }, { highWaterMark: 0 });
  const request = new Request(`${ORIGIN}/api/v1/documents?kind=plan`, {
    method: "POST", headers: { origin: ORIGIN, "content-type": "image/png", "x-real-ip": "203.0.113.1", cookie }, body: slow, duplex: "half",
  } as RequestInit);
  expect(await code(await send(request, none))).toBe("CONSENT_NEEDED");
  expect(start).not.toHaveBeenCalled();
});

it("gives a draft, also before there is a profile, and saves and logs nothing of the page", async () => {
  const cookie = await person("fresh_start");
  await allow(cookie);
  const before = await stored(cookie);
  const reply = await ask(cookie, await ticketOf(cookie));
  expect(await reply.json()).toEqual({ state: "done", draft: {
    kind: "measurements", date: null, heightCm: { value: 168, check: false }, weightKg: { value: 64.5, check: true }, waistCm: { value: 82, check: false }, unused: [],
  } });
  expect(((await (await ask(cookie, await ticketOf(cookie, "plan"))).json()) as { draft: { kind: string } }).draft.kind).toBe("plan");
  expect(await stored(cookie)).toEqual(before);
  expect(JSON.stringify(lines())).not.toMatch(/168 cm|heightCm|64\.5|Pushups|fake-|ticket/i);
  expect(lines().at(-1)).toMatchObject({ route: "/api/v1/profile" });
  expect((await home(new Request(`${ORIGIN}/api/v1/home`, { headers: { cookie } }), none)).status).toBe(409);
});

it.each<[Awaited<ReturnType<typeof fakeDocuments.read>>, DocumentReply]>([
  [{ state: "reading" }, { state: "reading", waitMs: 2_000 }],
  [{ state: "failed", reason: "unreadable" }, { state: "nothing", problem: "unreadable" }],
  [{ state: "failed", reason: "too_long" }, { state: "nothing", problem: "too_long" }],
  [{ state: "done", result: { height: null }, annotations: {} }, { state: "nothing", problem: "empty" }],
])("a job that is %j", async (job, reply) => {
  const cookie = await person();
  await allow(cookie);
  vi.spyOn(fakeDocuments, "read").mockResolvedValueOnce(job);
  expect(await (await ask(cookie, await ticketOf(cookie))).json()).toEqual(reply);
});

it("refuses the ticket of somebody else, a changed one, an old one and a cookie", async () => {
  const read = vi.spyOn(fakeDocuments, "read");
  const [one, two] = [await person(), await person()];
  await allow(one);
  const ticket = await ticketOf(one);
  const [body, signature] = ticket.split(".") as [string, string];
  const other = Buffer.from(Buffer.from(body, "base64url").toString().replace("measurements", "plan")).toString("base64url");
  const session = one.split("=")[1]!;
  for (const [cookie, sent] of [
    [two, ticket], [one, `${other}.${signature}`], [one, `${body}.${signature.slice(0, -2)}xx`], [one, body], [one, `${ticket}.x`], [one, "x"], [one, session],
  ] as const) {
    const response = await ask(cookie, sent);
    expect([response.status, await code(response)], sent).toEqual([404, "NOT_FOUND"]);
  }
  expect(await code(await ask(one, 7))).toBe("INVALID_INPUT");
  vi.useFakeTimers({ now: Date.now() + 601_000, toFake: ["Date"] });
  expect(await code(await ask(one, ticket))).toBe("NOT_FOUND");
  expect(read).not.toHaveBeenCalled();
});

it("a ticket is good for ten minutes and holds no more than the job", () => {
  const now = 1_800_000_000_000;
  const ticket = sealTicket({ jobId: "job-1", userId: "me", kind: "plan" }, now);
  expect(openTicket(ticket, "me", now + 599_000)).toEqual({ jobId: "job-1", kind: "plan" });
  expect(openTicket(ticket, "me", now + 600_000)).toBeNull();
});

it("takes only the three kinds of files, by what is in them, and at most 4 MB", async () => {
  const start = vi.spyOn(fakeDocuments, "start");
  const cookie = await person();
  await allow(cookie);
  const big = new Uint8Array(LIMITS.uploadBytes + 1);
  big.set(PNG);
  for (const [options, expected] of [
    [{ body: "<svg>" }, "UNSUPPORTED_MEDIA"], [{ body: "" }, "UNSUPPORTED_MEDIA"], [{ type: "application/pdf" }, "UNSUPPORTED_MEDIA"],
    [{ type: "image/heic" }, "UNSUPPORTED_MEDIA"], [{ body: big }, "TOO_LARGE"], [{ kind: "diagnosis" }, "INVALID_INPUT"],
  ] as const) expect(await code(await upload(cookie, options)), JSON.stringify(options).slice(0, 60)).toBe(expected);
  expect(start).not.toHaveBeenCalled();
  expect((await upload(cookie, { type: "application/pdf", body: "%PDF-1.7" })).status).toBe(202);
});

it("stops one person after 5 pages a day, and not the others", async () => {
  const [one, two] = [await person(), await person()];
  await allow(one);
  await allow(two);
  for (let i = 0; i < 5; i++) await ticketOf(one);
  const response = await upload(one);
  expect(await response.json()).toMatchObject({ error: { code: "RATE_LIMITED", message: "You can read more pages tomorrow." } });
  await ticketOf(two);
});

it("stops one address after 20 pages a day, before they count for everybody", async () => {
  const start = vi.spyOn(fakeDocuments, "start");
  const from = (cookie: string, address: string) => upload(cookie, { address });
  let cookie = "";
  for (let i = 0; i < 20; i++) {
    if (i % 5 === 0) await allow((cookie = await person()));
    expect((await from(cookie, "203.0.113.20")).status).toBe(202);
  }
  await allow((cookie = await person()));
  expect(await code(await from(cookie, "203.0.113.20"))).toBe("RATE_LIMITED");
  expect(start).toHaveBeenCalledTimes(20);
  expect((await from(cookie, "203.0.113.21")).status).toBe(202);
});
