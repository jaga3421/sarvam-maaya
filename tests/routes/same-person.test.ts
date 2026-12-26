import { globSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as enter, DELETE as leave } from "@/app/api/v1/session/route";
import { seal } from "@/server/cookies";
import { getStores } from "@/server/container";
import { inviteMark } from "@/server/invite";
import { getActor, ownerOf } from "@/server/session";
import { ORIGIN, post, setUpServer } from "./setup";

vi.mock("next/server", () => ({ after: () => {} }));
beforeEach(setUpServer);
afterEach(() => vi.restoreAllMocks());

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

// Nobody is signed in yet for the first two. The third exists only with accounts: tests/contract/sign-in.test.ts checks it.
const OPEN = ["POST session", "POST invite", "PUT session"];
const ROOT = resolve(import.meta.dirname, "../../src/app/api/v1");
/** Every route there is, so that a new one is checked too. */
const ROUTES = (await Promise.all(globSync("**/route.ts", { cwd: ROOT }).sort().map(async (file) => {
  const handlers = (await import(resolve(ROOT, file))) as Record<string, unknown>;
  return ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((method) => method in handlers)
    .map((method): [string, string, Handler] => [`${method} ${file.replace("/route.ts", "")}`, method, handlers[method] as Handler]);
}))).flat().filter(([name]) => !OPEN.includes(name));

async function send(handler: Handler, method: string, cookie: string, owner?: string, body: unknown = {}) {
  const headers = { cookie, ...(owner && { "x-maaya-owner": owner }) };
  const request = method === "GET" ? new Request(`${ORIGIN}/api/v1/x`, { headers }) : new Request(post("/api/v1/x", body, headers), { method });
  const response = await handler(request, { params: Promise.resolve({ id: "w", setId: "s" }) });
  const text = await response.text();
  return { status: response.status, error: text ? JSON.parse(text).error : undefined, cookie: response.headers.get("set-cookie") };
}
async function signIn() {
  const { cookie } = await send(enter as Handler, "POST", `maaya_invite=${seal({ inv: inviteMark() })}`, undefined, { persona: "sample_beginner" });
  const own = cookie!.split(";")[0]!;
  const actor = await getActor(new Request(ORIGIN, { headers: { cookie: own } }));
  return { cookie: own, owner: ownerOf(actor), read: () => getStores().store.read(actor) };
}

it("finds the routes", () => {
  expect(ROUTES.length).toBeGreaterThan(30);
  expect(ROUTES.map(([name]) => name)).toEqual(expect.arrayContaining([
    "PUT profile", "POST consents", "POST calls", "PUT plan", "DELETE plan", "POST workouts/[id]/log", "POST notes/pain", "POST documents",
    "POST devices", "DELETE devices", "DELETE me", "DELETE session",
  ]));
});

it.each(ROUTES)("%s refuses a page about the person before, and saves nothing", async (_, method, handler) => {
  const [before, now] = [await signIn(), await signIn()];
  const [theirs, own] = [await before.read(), await now.read()];
  const reply = await send(handler, method, now.cookie, before.owner);
  expect(reply).toEqual({
    status: 403, cookie: null,
    error: { code: "OTHER_PERSON", message: "Somebody else is signed in on this device now. Nothing was saved.", retryable: false },
  });
  expect([await before.read(), await now.read()]).toStrictEqual([theirs, own]);
});

it.each(ROUTES)("%s goes on for the person who is signed in, and for an older page that names nobody", async (_, method, handler) => {
  for (const isNamed of [true, false]) {
    const { cookie, owner } = await signIn();
    expect((await send(handler, method, cookie, isNamed ? owner : undefined)).error?.code).not.toBe("OTHER_PERSON");
  }
});

it("lets everybody leave whose session is over, whatever their page says", async () => {
  const { owner } = await signIn();
  for (const cookie of ["", "maaya_session=broken"]) {
    const reply = await send(leave as Handler, "DELETE", cookie, owner);
    expect([reply.status, reply.cookie]).toEqual([204, expect.stringContaining("maaya_session=;")]);
  }
});
