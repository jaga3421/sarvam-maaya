import type { DeviceRequest, DeviceSaved, DeviceStates } from "@/contracts/devices";
import { ApiError, requestFor } from "../request";
import { deviceKind } from "./browser";

// Used by the layout, so it reaches strangers too: keep product words out, and do not import ../api.ts.

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const READY_MS = 10_000;

export type Permission = NotificationPermission | "unsupported";

export const permission = (): Permission =>
  KEY && "Notification" in window && "PushManager" in window && "serviceWorker" in navigator ? Notification.permission : "unsupported";

/** Call it first thing in the tap, before anything is awaited. Otherwise an iPhone does not ask. */
export const askPermission = (): Promise<Permission> =>
  permission() === "unsupported" ? Promise.resolve("unsupported") : Notification.requestPermission();

function keyBytes(): Uint8Array<ArrayBuffer> {
  const text = atob(KEY.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

const hasOurKey = (subscription: PushSubscription): boolean => {
  const theirs = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0));
  const ours = keyBytes();
  return theirs.length === ours.length && ours.every((byte, index) => theirs[index] === byte);
};

const registration = (): Promise<ServiceWorkerRegistration> => Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no service worker")), READY_MS)),
]);

function save(owner: string, subscription: PushSubscription): Promise<DeviceSaved> {
  const { endpoint, keys } = subscription.toJSON();
  const kind = deviceKind();
  const body = {
    endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth },
    platform: kind === "Android" ? "android" : kind === "desktop" ? "desktop" : "ios",
  } as DeviceRequest;
  return requestFor(owner)<DeviceSaved>("POST", "/devices", body, { staysHere: true });
}

/** Whom the push address of this browser was made for, as the server's mark for that person. */
const OWNER = "maaya.push.owner";
function readOwner(): string | null {
  try {
    return localStorage.getItem(OWNER);
  } catch {
    return null;
  }
}
function keepOwner(owner: string): void {
  try {
    localStorage.setItem(OWNER, owner);
  } catch { /* then the next page makes a new address */ }
}

/** Tabs share one subscription, so they change it one after the other. */
const alone = (work: () => Promise<void>): Promise<void> =>
  "locks" in navigator ? navigator.locks.request("maaya.push", work) : work();

/** After this a push to the address goes nowhere, whoever still has it. */
async function giveUp(worker: ServiceWorkerRegistration, subscription: PushSubscription): Promise<void> {
  for (const shown of await worker.getNotifications()) shown.close();
  await subscription.unsubscribe();
}

/**
 * Subscribes this browser, once notifications are allowed, and saves it. An address that was made for another person
 * is never used again: that person may have left without a word, for example when the session ended, and the server
 * would still ring it for them. `person` is whoever is on the page when it begins, and all of it is for them.
 */
export const subscribe = (person: string | null): Promise<void> => alone(async () => {
  const worker = await registration();
  const { owner } = await requestFor(person)<DeviceStates>("GET", "/devices", undefined, { staysHere: true });
  let subscription = await worker.pushManager.getSubscription();
  if (subscription && !(hasOurKey(subscription) && readOwner() === owner)) {
    await giveUp(worker, subscription);
    subscription = null;
  }
  subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() });
  keepOwner(owner);
  const isSaved = await save(owner, subscription).then(() => true, (error: unknown) => {
    if (error instanceof ApiError && error.code === "OTHER_PERSON") return false;
    throw error;
  });
  if (isSaved) return;
  // Somebody else signed in meanwhile, in another tab.
  await giveUp(worker, subscription);
  throw new Error("another person");
});

/** Sends the subscription again if there is one. That repairs one that got lost, or that belongs to somebody else. */
export async function repair(person: string | null): Promise<void> {
  if (permission() !== "granted") return;
  if (await (await registration()).pushManager.getSubscription()) await subscribe(person);
}

/**
 * After the data of this person is gone. The server has no address of theirs any more, so only this browser has to let
 * go of it. An address that somebody else has got meanwhile stays.
 */
export const forgetAddress = (owner: string): Promise<void> => alone(async () => {
  const whose = readOwner();
  if (whose !== null && whose !== owner) return;
  const worker = await navigator.serviceWorker?.getRegistration();
  const subscription = await worker?.pushManager?.getSubscription();
  if (worker && subscription) await giveUp(worker, subscription);
  localStorage.removeItem(OWNER);
});

const LEAVE_MS = 3_000;

/**
 * Stops rings on this device for the person who is leaving. The next person gets a new address.
 * If the server cannot be told, the address itself is given up, so a ring to it goes nowhere. Unless somebody else is
 * signed in by now: then the address is theirs.
 */
export const forget = (person: string | null): Promise<void> => alone(async () => {
  const worker = await navigator.serviceWorker?.getRegistration();
  const subscription = await worker?.pushManager?.getSubscription();
  if (!worker || !subscription) return;
  for (const shown of await worker.getNotifications()) shown.close();
  const { endpoint } = subscription;
  await requestFor(person)<void>("DELETE", "/devices", { endpoint }, { staysHere: true, limitMs: LEAVE_MS }).catch(async (error: unknown) => {
    if (!(error instanceof ApiError && error.code === "OTHER_PERSON")) await subscription.unsubscribe();
  });
});
