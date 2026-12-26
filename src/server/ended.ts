import { cache } from "react";
import type { SessionOf } from "@/adapters/auth/session";
import type { MarkStore } from "@/ports/marks";
import type { Id } from "@/domain/types";
import { getStores } from "./container";

// Supabase ends a session at once, but the short token of it stays good until its own end, usually an hour. We only check
// the signature, so we remember here which sessions are over, for as long as such a token can live.
//
// Two marks: one of the session, "over" or "kept <change>", and one of the person, the last change of their password. After
// a change only the session that made it counts, and those that log in later. No times are compared, because the clocks of
// Supabase and ours can differ.

const OVER = "over";
const sessionMark = (id: string): string => `session:${id}`;
const personMark = (userId: Id): string => `password:${userId}`;
const kept = (change: string): string => `kept ${change}`;
/** Longer than any token that is out there now. */
const lifeOf = ({ seconds }: SessionOf): number => seconds + 300;
/** The check comes before everything else that a request does. Without an answer by then the request goes on. */
const READ_MS = 1_000;

const marks = (): MarkStore | null => getStores().marks;

async function readSoon(names: string[]): Promise<(string | null)[] | null> {
  const store = marks();
  if (!store) return null;
  let timer: ReturnType<typeof setTimeout>;
  try {
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("The marks of sessions did not come in time")), READ_MS)));
    return await Promise.race([store.read(names), late]);
  } catch (error) {
    console.error(JSON.stringify({ sessions: "not checked", cause: error instanceof Error ? error.message : typeof error }));
    return null;
  } finally {
    clearTimeout(timer!);
  }
}

/**
 * Whether somebody logged out of this session, or changed the password elsewhere. False too when nobody can say: a store
 * that is down must not sign everybody out. What cannot be taken back asks Supabase itself, see `isStillSignedIn`.
 * A page asks for its visitor several times, and this only once.
 */
export const isOver = cache(async (userId: Id, sessionId: string): Promise<boolean> => {
  const found = await readSoon([sessionMark(sessionId), personMark(userId)]);
  if (!found) return false;
  const [mine, change] = found;
  return mine === OVER || (change != null && mine !== kept(change));
});

export const endOne = async (session: SessionOf): Promise<void> => marks()?.write(sessionMark(session.id), OVER, lifeOf(session));

/** After a new password. This session first, so that it is never over itself. */
export async function endOthers(userId: Id, session: SessionOf): Promise<void> {
  const change = crypto.randomUUID();
  await marks()?.write(sessionMark(session.id), kept(change), lifeOf(session));
  await marks()?.write(personMark(userId), change, lifeOf(session));
}

/**
 * For somebody who logs in soon after a change. Read the change first, then ask Supabase whether the session still counts,
 * and only then keep it: a session that Supabase knows after the change is a new one.
 */
export const lastChange = async (userId: Id): Promise<string | null> => (await readSoon([personMark(userId)]))?.[0] ?? null;
export const keepAfter = async (change: string, session: SessionOf): Promise<void> => marks()?.write(sessionMark(session.id), kept(change), lifeOf(session));
