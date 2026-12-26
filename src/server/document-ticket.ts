import { createHmac, timingSafeEqual } from "node:crypto";
import type { DocumentKind } from "@/domain/documents";
import type { Id } from "@/domain/types";
import { getConfig } from "./config";

// What the browser holds while a page is being read, so that no job has to be stored. Signed, like the cookies, but
// under its own prefix: a ticket is never a cookie, and a cookie is never a ticket.

const LIFE_SECONDS = 600;

interface Ticket { jobId: string; userId: Id; kind: DocumentKind }

const signature = (body: string): Buffer => createHmac("sha256", getConfig().sessionSecret).update(`doc.v1.${body}`).digest();

export function sealTicket({ jobId, userId, kind }: Ticket, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ jobId, userId, kind, exp: Math.floor(now / 1000) + LIFE_SECONDS })).toString("base64url");
  return `${body}.${signature(body).toString("base64url")}`;
}

/** The job, or null when the ticket was changed, is too old, or belongs to somebody else. */
export function openTicket(value: string, userId: Id, now = Date.now()): Omit<Ticket, "userId"> | null {
  const [body, sent, ...rest] = value.split(".");
  if (!body || !sent || rest.length > 0) return null;
  const given = Buffer.from(sent, "base64url");
  const expected = signature(body);
  // Comparing the text too refuses a second spelling of the same bytes.
  if (given.length !== expected.length || !timingSafeEqual(given, expected) || given.toString("base64url") !== sent) return null;
  const ticket = JSON.parse(Buffer.from(body, "base64url").toString()) as Ticket & { exp: number };
  return ticket.userId === userId && ticket.exp > now / 1000 ? { jobId: ticket.jobId, kind: ticket.kind } : null;
}
