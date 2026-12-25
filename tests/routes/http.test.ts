import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { DomainError } from "@/domain/errors";
import { seal } from "@/server/cookies";
import { empty, json, route } from "@/server/http";
import { ORIGIN, lines, post, setUpServer } from "./setup";

beforeEach(setUpServer);
afterEach(() => vi.restoreAllMocks());

const context = { params: Promise.resolve({ id: "7" }) };
const Body = z.strictObject({ name: z.string().max(5), list: z.array(z.object({ reps: z.number() })).optional() });
const echo = route({ name: "/api/v1/echo/{id}", signedIn: false, body: Body }, async ({ body, params }) => json({ body, params }));
const mine = route({ name: "/api/v1/mine", signedIn: true }, async ({ actor }) => json(actor));

it("gives the handler the checked body and the params, and forbids caching", async () => {
  const response = await echo(post("/api/v1/echo/7", { name: "Asha" }), context);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ body: { name: "Asha" }, params: { id: "7" } });
});

it.each([
  ["no origin", { origin: null }, 403],
  ["another site", { origin: "https://evil.test" }, 403],
  ["another port", { origin: "http://localhost:3001" }, 403],
  ["a sandboxed page", { origin: "null" }, 403],
  ["APP_ORIGIN", { origin: ORIGIN }, 200],
  ["its own address", { origin: "https://preview.test", host: "preview.test", "x-forwarded-proto": "https" }, 200],
])("checks where a write comes from: %s", async (_, headers, status) => {
  expect((await echo(post("/api/v1/echo/7", { name: "Asha" }, headers), context)).status).toBe(status);
});

it("does not check the origin of a read, or of a route outside /api/v1", async () => {
  const open = route({ name: "/any", signedIn: false }, async () => empty());
  expect((await open(new Request(`${ORIGIN}/api/v1/any`), context)).status).toBe(204);
  expect((await open(post("/api/hooks/any", {}, { origin: null }), context)).status).toBe(204);
});

it("checks the origin before the session, and the session before the body", async () => {
  const both = route({ name: "/both", signedIn: true, body: Body }, async () => empty());
  const code = async (request: Request) => ((await (await both(request, context)).json()) as { error: { code: string } }).error.code;
  expect(await code(post("/api/v1/both", {}, { origin: null }))).toBe("FORBIDDEN");
  expect(await code(post("/api/v1/both", {}))).toBe("NOT_SIGNED_IN");
  expect(await code(post("/api/v1/both", {}, { cookie: `maaya_session=${seal({ uid: "u" })}` }))).toBe("INVALID_INPUT");
});

it("names each wrong field, and never repeats what was sent", async () => {
  const response = await echo(post("/api/v1/echo/7", { name: "far too long", list: [{ reps: 1 }, { reps: "x" }], secret: 1 }), context);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "INVALID_INPUT", message: "Something in the form is not right.", retryable: false, details: { fields: ["name", "list.1.reps"] } },
  });
});

it.each(["{", "", "null", "[]"])("refuses the body %j", async (body) => {
  expect((await echo(post("/api/v1/echo/7", body), context)).status).toBe(400);
});

it("refuses a body over 100 KB, also when the length is hidden", async () => {
  expect((await echo(post("/api/v1/echo/7", { name: "a".repeat(100_001) }), context)).status).toBe(413);
  const stream = new ReadableStream({
    pull: (controller) => controller.enqueue(new Uint8Array(60_000)),
  });
  const init = { method: "POST", body: stream, headers: { origin: ORIGIN }, duplex: "half" };
  expect((await echo(new Request(`${ORIGIN}/api/v1/echo/7`, init as RequestInit), context)).status).toBe(413);
});

it("knows the user from the session cookie only", async () => {
  const get = (cookie: string) => mine(new Request(`${ORIGIN}/api/v1/mine`, { headers: { cookie } }), context);
  const good = seal({ uid: "0b6f1c1e-user" });
  expect(await (await get(`other=1; maaya_session=${good}`)).json()).toEqual({ kind: "user", userId: "0b6f1c1e-user" });

  const [body, signature] = good.split(".") as [string, string];
  const forged = Buffer.from(JSON.stringify({ v: 1, uid: "someone-else", exp: 9_999_999_999 })).toString("base64url");
  const old = seal({ uid: "u" }, Date.now() - 31 * 24 * 60 * 60 * 1000);
  for (const bad of ["", "x", ".", `${forged}.${signature}`, `${body}.${signature}x`, `${body}.`, `${good}.x`, old, seal({ inv: 1 })]) {
    const response = await get(`maaya_session=${bad}`);
    expect(response.status, bad).toBe(401);
  }
});

it("maps a known refusal, with its details", async () => {
  const past = route({ name: "/past", signedIn: false }, async () => {
    throw new DomainError("TIME_PAST", { suggestion: "today at 4:00 PM" });
  });
  const response = await past(new Request(`${ORIGIN}/api/v1/past`), context);
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    error: { code: "TIME_PAST", message: "That time has already passed.", retryable: false, details: { suggestion: "today at 4:00 PM" } },
  });
});

it("hides an unknown error from the visitor, and its message from the log", async () => {
  const broken = route({ name: "/broken", signedIn: false }, async () => {
    throw new TypeError("private words");
  });
  const response = await broken(new Request(`${ORIGIN}/api/v1/broken?token=private`), context);
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain("private");
  expect(lines()).toHaveLength(1);
  expect(lines()[0]).toMatchObject({ code: "INTERNAL", cause: "TypeError", at: expect.stringContaining("http.test.ts") });
  expect(JSON.stringify(lines())).not.toContain("private");
});

it("writes one line with only safe fields", async () => {
  await mine(
    new Request(`${ORIGIN}/api/v1/mine?q=private`, { headers: { cookie: `maaya_session=${seal({ uid: "0b6f1c1e-9999-private" })}` } }),
    context,
  );
  expect(lines()).toEqual([{ method: "GET", route: "/api/v1/mine", status: 200, ms: expect.any(Number), user: "0b6f1c1e" }]);
});
