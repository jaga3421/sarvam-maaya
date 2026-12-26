import { createSign } from "node:crypto";
import { isAppAddress, tokenOf } from "@/domain/devices";
import type { PushMessage, PushSender } from "@/ports/push";

// Rings the Android app through Firebase Cloud Messaging: https://firebase.google.com/docs/cloud-messaging/send/v1-api

export interface FcmAccount { projectId: string; clientEmail: string; privateKey: string }

const TOKENS = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const TIMEOUT_MS = 8_000;
/** The phone rings for 45 seconds and the server waits 60, so a later message is of no use. */
const RING_SECONDS = 30;
const NOTE_SECONDS = 600;
const HOUR = 3600;
/** A pass is taken as old this long before its end. */
const SPARE_SECONDS = 300;

/**
 * Only data, and no `notification`: then the app itself always gets the message, also when it is closed, and can show a
 * call. Firebase wants every value to be text.
 */
export const messageOf = (token: string, { title, body, navigate, tag, ring, isOver }: PushMessage) => {
  const { pathname, search } = new URL(navigate);
  const data = ring ? { kind: "ring", call: tag, ticket: ring.ticket } : isOver ? { kind: "over", call: tag }
    : { kind: "note", title, body, path: pathname + search, tag };
  return {
    message: {
      token,
      data,
      // Google slows down an app whose urgent messages show nothing, so the end of a ring is an ordinary one.
      android: { priority: ring ? "HIGH" : "NORMAL", ttl: `${ring || isOver ? RING_SECONDS : NOTE_SECONDS}s` },
    },
  };
};

const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");

/** What Google changes into a pass for an hour. */
function claim({ clientEmail, privateKey }: FcmAccount, now: number): string {
  const text = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: clientEmail, scope: SCOPE, aud: TOKENS, iat: now, exp: now + HOUR })}`;
  return `${text}.${createSign("RSA-SHA256").update(text).sign(privateKey, "base64url")}`;
}

/** One pass serves all pushes of this server until it is old. */
let pass: { value: string; account: string; until: number } | null = null;

async function getPass(account: FcmAccount): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  if (pass && pass.account === account.clientEmail && pass.until > now) return pass.value;
  const response = await fetch(TOKENS, {
    method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS),
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: claim(account, now) }),
  });
  if (!response.ok) return null;
  const { access_token: value, expires_in: seconds } = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!value) return null;
  pass = { value, account: account.clientEmail, until: now + (seconds ?? HOUR) - SPARE_SECONDS };
  return value;
}

/** The account is read at the first push, so a broken setting is reported by name. Null without one: nothing is sent. */
export const fcmSender = (accountOf: () => FcmAccount | null): PushSender => ({
  async send({ endpoint }, message) {
    const account = accountOf();
    if (!account || !isAppAddress(endpoint)) return 0;
    try {
      const value = await getPass(account);
      // Our own trouble, which must not look like a phone that is gone.
      if (!value) return 0;
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}/messages:send`, {
        method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Authorization: `Bearer ${value}`, "Content-Type": "application/json" },
        body: JSON.stringify(messageOf(tokenOf(endpoint), message)),
      });
      if (response.status === 401) pass = null;
      // 404 is also the answer for a project that is not there. Only "unregistered" says that the app is gone.
      if (response.status === 404 && !(await response.text()).includes("UNREGISTERED")) return 0;
      return response.status;
    } catch {
      return 0;
    }
  },
});

/** Each device through the service that its address belongs to. */
export const eitherSender = (browsers: PushSender, app: PushSender): PushSender => ({
  send: (device, message) => (isAppAddress(device.endpoint) ? app : browsers).send(device, message),
});
