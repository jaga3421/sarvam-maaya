import { createHash, timingSafeEqual } from "node:crypto";

/** What the request carries as its pass. */
export const bearerOf = (request: Request): string | undefined => /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

/** Whether the request carries this secret. Without a secret of our own, nobody has the right one. */
export function hasBearer(request: Request, secret: string | null | undefined): boolean {
  const given = bearerOf(request);
  if (!secret || !given) return false;
  // Hashed first, so that both sides have one length and the time says nothing.
  return timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(secret).digest());
}
