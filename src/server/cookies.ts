import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { LIMITS } from "@/domain/limits";
import { getConfig } from "./config";

// Signed cookies: base64url(JSON) + "." + base64url(HMAC-SHA256 of the first part).

export type CookieName = "maaya_invite" | "maaya_session";

const LIFE_SECONDS = LIMITS.sessionDays * 24 * 60 * 60;

const signature = (body: string): Buffer => createHmac("sha256", getConfig().sessionSecret).update(body).digest();

/** Signs the content and adds when it ends. */
export function seal(content: Record<string, unknown>, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + LIFE_SECONDS;
  const body = Buffer.from(JSON.stringify({ v: 1, ...content, exp })).toString("base64url");
  return `${body}.${signature(body).toString("base64url")}`;
}

/** The content, or null when the value was changed, has ended, or was not made by us. */
export function unseal(value: string | undefined, now = Date.now()): Record<string, unknown> | null {
  const [body, sent, ...rest] = value?.split(".") ?? [];
  if (!body || !sent || rest.length > 0) return null;
  const given = Buffer.from(sent, "base64url");
  const expected = signature(body);
  // Comparing the text too refuses a second spelling of the same bytes.
  if (given.length !== expected.length || !timingSafeEqual(given, expected) || given.toString("base64url") !== sent) return null;
  const content = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, unknown>;
  return content.v === 1 && typeof content.exp === "number" && content.exp > now / 1000 ? content : null;
}

/** Routes pass their request. Pages leave it out, and Next.js provides the cookies. */
export async function readCookie(name: CookieName, request?: Request): Promise<string | undefined> {
  if (!request) return (await cookies()).get(name)?.value;
  const pairs = request.headers.get("cookie")?.split(";") ?? [];
  return pairs.map((pair) => pair.trim()).find((pair) => pair.startsWith(`${name}=`))?.slice(name.length + 1);
}

export function isLocal(request: Request): boolean {
  const { hostname } = new URL(`http://${request.headers.get("host") ?? new URL(request.url).host}`);
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/** A Set-Cookie header value. A null value removes the cookie. */
export function setCookie(request: Request, name: CookieName, value: string | null): string {
  const age = value === null ? 0 : LIFE_SECONDS;
  return `${name}=${value ?? ""}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${isLocal(request) ? "" : "; Secure"}`;
}
