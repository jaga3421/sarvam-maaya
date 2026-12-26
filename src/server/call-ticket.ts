import { createHmac, timingSafeEqual } from "node:crypto";
import type { Id } from "@/domain/types";
import { getConfig } from "./config";

// Goes out with a ring to the Android app, and comes back when the person taps Decline there. It opens nothing else.

/** A ring ends after a minute. */
const LIFE_SECONDS = 120;

const signature = (body: string): Buffer => createHmac("sha256", getConfig().sessionSecret).update(`decline.v1.${body}`).digest();

export function callTicket(userId: Id, callId: Id, now = Date.now()): string {
  const body = `${userId}.${callId}.${Math.floor(now / 1000) + LIFE_SECONDS}`;
  return `${body}.${signature(body).toString("base64url")}`;
}

/** Whose call it is, or null when the ticket was changed or is too old. */
export function openCallTicket(value: string, now = Date.now()): { userId: Id; callId: Id } | null {
  const [userId, callId, until, sent, ...rest] = value.split(".");
  if (!userId || !callId || !until || !sent || rest.length > 0) return null;
  const given = Buffer.from(sent, "base64url");
  const expected = signature(`${userId}.${callId}.${until}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(until) > now / 1000 ? { userId, callId } : null;
}
