import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/invite/route";
import { getStores } from "@/server/container";
import { addressMark } from "@/server/address";
import { isInvited } from "@/server/session";
import { CODE, ORIGIN, lines, post, setUpServer } from "./setup";

beforeEach(() => {
  setUpServer();
  delete (globalThis as { maayaStores?: unknown }).maayaStores;
});
afterEach(() => vi.restoreAllMocks());

const context = { params: Promise.resolve({}) };
const send = (code: unknown, address: string, headers: Record<string, string | null> = {}) =>
  POST(post("/api/v1/invite", { code }, { "x-real-ip": address, ...headers }), context);
const errorOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

it("sets a signed cookie for the right code", async () => {
  const response = await send(` ${CODE} `, randomUUID());
  expect(response.status).toBe(204);
  const cookie = response.headers.get("set-cookie")!;
  expect(cookie).toMatch(/^maaya_invite=[\w-]+\.[\w-]+; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax$/);

  const value = cookie.split(";")[0]!;
  const visit = (sent: string) => isInvited(new Request(ORIGIN, { headers: { cookie: sent } }));
  expect(await visit(value)).toBe(true);
  expect(await visit(value.replace("maaya_invite=", "maaya_invite=e"))).toBe(false);
  // Always another letter, whatever the signature is.
  expect(await visit(value.replace(/\.(.)/, (_, first) => (first === "A" ? ".B" : ".A")))).toBe(false);
  expect(await visit("")).toBe(false);
});

it("marks the cookie Secure away from this machine", async () => {
  const response = await send(CODE, randomUUID(), { host: "maaya.test" });
  expect(response.headers.get("set-cookie")).toContain("; Secure");
});

it("refuses a wrong code and a request from another site", async () => {
  const wrong = await send("nope", randomUUID());
  expect(wrong.status).toBe(403);
  expect(wrong.headers.get("set-cookie")).toBeNull();
  expect(await errorOf(wrong)).toBe("INVITE_WRONG");
  expect(await errorOf(await send(CODE, randomUUID(), { origin: "https://evil.test" }))).toBe("FORBIDDEN");
  expect(await errorOf(await send("", randomUUID()))).toBe("INVALID_INPUT");
});

it("allows 10 wrong codes from one address, then refuses even the right one", async () => {
  const address = randomUUID();
  for (let i = 0; i < 10; i++) expect(await errorOf(await send("nope", address))).toBe("INVITE_WRONG");
  // The right code still works here, and does not count as a try.
  for (let i = 0; i < 3; i++) expect((await send(CODE, address)).status).toBe(204);

  const eleventh = await send("nope", address);
  expect(eleventh.status).toBe(429);
  expect(await errorOf(eleventh)).toBe("RATE_LIMITED");
  expect((await send(CODE, address)).status).toBe(429);
  expect((await send(CODE, randomUUID())).status).toBe(204);
});

it("counts tries that arrive together", async () => {
  const address = randomUUID();
  const replies = await Promise.all(Array.from({ length: 30 }, () => send("nope", address)));
  expect(replies.filter((reply) => reply.status === 403)).toHaveLength(10);
});

it("never stores or logs the address or the code", async () => {
  const hit = vi.spyOn(getStores().rate, "hit");
  const address = "203.0.113.9";
  await send("my-wrong-code", address);
  await send(CODE, address);
  expect(JSON.stringify(hit.mock.calls)).not.toContain(address);
  expect(lines()).toEqual([
    { method: "POST", route: "/api/v1/invite", status: 403, ms: expect.any(Number), code: "INVITE_WRONG" },
    { method: "POST", route: "/api/v1/invite", status: 204, ms: expect.any(Number) },
  ]);
});

it("a new code ends the old invites", async () => {
  const cookie = (await send(CODE, randomUUID())).headers.get("set-cookie")!.split(";")[0]!;
  const visit = () => new Request(ORIGIN, { headers: { cookie } });
  expect(await isInvited(visit())).toBe(true);
  expect(Buffer.from(cookie.split("=")[1]!.split(".")[0]!, "base64url").toString()).not.toContain(CODE);
  vi.stubEnv("INVITE_CODE", "another-test-code");
  vi.resetModules();
  const fresh = await import("@/server/session");
  expect(await fresh.isInvited(visit())).toBe(false);
});

it("allows 500 wrong codes from everywhere in 10 minutes", async () => {
  for (let i = 0; i < 500; i++) expect((await send("nope", `198.51.${i >> 8}.${i & 255}`)).status).toBe(403);
  expect((await send("nope", "203.0.113.1")).status).toBe(429);
  expect((await send(CODE, "203.0.113.2")).status).toBe(429);
});

it("counts one IPv6 network as one address, however it is written", () => {
  const mark = (address: string) => addressMark(new Request(ORIGIN, { headers: { "x-real-ip": address } }));
  const home = mark("2001:db8:1:2::1");
  for (const same of ["2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:0DB8:0001:0002:0:0:0:9"]) expect(mark(same)).toBe(home);
  for (const other of ["2001:db8:1:3::1", "2001:db8::1", "::1"]) expect(mark(other)).not.toBe(home);
  expect(mark("::ffff:203.0.113.9")).toBe(mark("203.0.113.9"));
  expect(mark("203.0.113.9")).not.toBe(mark("203.0.113.8"));
  expect(home).not.toContain("2001");
});
