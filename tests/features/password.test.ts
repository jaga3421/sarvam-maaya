import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { changePassword, checkNew, keepGuest, logIn, signUp } from "@/features/login/password";

const ways = { url: "https://project.example", publishableKey: "public", cookie: "maaya_auth" };
type Answer = [status: number, body: unknown] | "lost";
let answers: Answer[] = [];
let sent: { url: string; method: string; body: Record<string, unknown>; token: string }[] = [];

beforeEach(() => {
  [answers, sent] = [[], []];
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    sent.push({ url: url.href, method: init.method!, body: init.body ? JSON.parse(String(init.body)) : {}, token: headers.Authorization!.slice("Bearer ".length) });
    const answer = answers.shift() ?? "lost";
    if (answer === "lost") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(answer[1]), { status: answer[0] });
  });
});
afterEach(() => vi.unstubAllGlobals());

const session: Answer = [200, { access_token: "a", refresh_token: "r" }];
const tokens = { accessToken: "a", refreshToken: "r" };
const told = (work: Promise<unknown>) => work.then(() => null, (error: Error) => error.message);

it("sends an address and a password to Supabase and nowhere else", async () => {
  answers = [session, session];
  expect(await logIn(ways, "a@mail.com", "test-password")).toEqual(tokens);
  expect(await signUp(ways, "a@mail.com", "test-password")).toEqual(tokens);
  expect(sent.map(({ url }) => url)).toEqual(["https://project.example/auth/v1/token?grant_type=password", "https://project.example/auth/v1/signup"]);
  // Neither is ever in an address, which others could log.
  expect(sent.map(({ url }) => url).join()).not.toMatch(/mail|test-password/);
});

it("says that a mail comes first when Supabase gives no session yet", async () => {
  answers = [[200, { id: "somebody", identities: [] }], [200, { is_anonymous: true }], [200, { is_anonymous: true }]];
  expect(await signUp(ways, "a@mail.com", "test-password")).toBeNull();
  expect(await keepGuest(ways, "guest", "a@mail.com", "test-password")).toEqual({ state: "mail" });
  expect(sent[2]).toMatchObject({ method: "PUT", token: "guest", url: "https://project.example/auth/v1/user" });
});

it.each<[string, Answer, RegExp]>([
  ["a wrong password", [400, { code: "invalid_credentials" }], /do not work together/],
  ["accounts that are off", [422, { code: "email_provider_disabled" }], /Accounts are not open yet/],
  ["too many tries", [429, { code: "over_request_rate_limit" }], /Too many tries/],
  ["a limit without a name", [429, {}], /Too many tries/],
  ["trouble at Supabase", [503, {}], /did not answer/],
  ["no connection", "lost", /could not connect/],
])("explains %s in plain words", async (_, answer, words) => {
  answers = [answer];
  expect(await told(logIn(ways, "a@mail.com", "test-password"))).toMatch(words);
});

it("does not say that an address has an account", async () => {
  const all = [];
  for (const code of ["user_already_exists", "email_address_invalid", "validation_failed"]) {
    answers = [[422, { code, message: "User already registered" }]];
    all.push(await told(signUp(ways, "a@mail.com", "test-password")));
  }
  expect(new Set(all).size).toBe(1);
});

it("a guest whose account was made already hears its address, and another refusal is told", async () => {
  answers = [[200, { is_anonymous: false, email: "first@mail.com" }], [200, { is_anonymous: true }], [422, { code: "email_exists" }]];
  expect(await keepGuest(ways, "guest", "a@mail.com", "test-password")).toEqual({ state: "earlier", email: "first@mail.com" });
  expect(sent).toHaveLength(1);
  expect(await told(keepGuest(ways, "guest", "a@mail.com", "test-password"))).toMatch(/could not make an account/);
});

it("changes a password only after the one of now, and ends the extra session when that fails", async () => {
  answers = [session, [200, {}]];
  expect(await changePassword(ways, "a@mail.com", "test-old-one", "test-new-one")).toEqual(tokens);
  expect(sent[1]).toMatchObject({ method: "PUT", token: "a", body: { password: "test-new-one", current_password: "test-old-one" } });
  sent = [];
  answers = [session, [422, { code: "weak_password", weak_password: { reasons: ["pwned"] } }], [204, {}]];
  expect(await told(changePassword(ways, "a@mail.com", "test-old-one", "test-new-one"))).toMatch(/too easy to guess/);
  expect(sent.at(-1)!.url).toBe("https://project.example/auth/v1/logout?scope=local");
});

it("a new password needs 8 characters and at most 72 bytes", () => {
  expect(checkNew("1234567")).toMatch(/at least 8/);
  expect([checkNew("12345678"), checkNew("x".repeat(72))]).toEqual([null, null]);
  expect([checkNew("x".repeat(73)), checkNew("அ".repeat(25))].every((text) => /too long/.test(text!))).toBe(true);
});
