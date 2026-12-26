import type { DeviceRequest, DeviceSaved, DeviceStates } from "@/contracts/devices";
import { ApiError, requestFor } from "../request";
import { deviceKind } from "./browser";
import { allowPhone, askPhone, isPhoneApp, onPhoneState, phoneState, readPhone } from "./phone";

// Used by the layout, so it reaches strangers too: keep product words out, and do not import ../api.ts.

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const READY_MS = 10_000;

/** "asking" for the short time in which our Android app has not answered yet. */
export type Permission = NotificationPermission | "unsupported" | "asking";

/** Why the Android app cannot ring although the phone would allow it: this server has no settings for it. */
let isOff = false;

function phonePermission(): Permission {
  const state = phoneState();
  if (!state) return "asking";
  return state.canRing && !isOff ? state.notifications : "unsupported";
}

export function permission(): Permission {
  if (isPhoneApp()) return phonePermission();
  return KEY && "Notification" in window && "PushManager" in window && "serviceWorker" in navigator ? Notification.permission : "unsupported";
}
/** For useSyncExternalStore. A browser does not say when it changes. */
export const onPermission = onPhoneState;

/** Call it first thing in the tap, before anything is awaited. Otherwise an iPhone does not ask. */
export async function askPermission(): Promise<Permission> {
  if (isPhoneApp()) {
    await allowPhone();
    return phonePermission();
  }
  return permission() === "unsupported" ? "unsupported" : Notification.requestPermission();
}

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

/** Where a push reaches this device: a subscription of the browser, or the Firebase token of our Android app. */
interface Address {
  endpoint: string; toRequest: () => DeviceRequest; isOurs: () => boolean;
  /** After this a push to it goes nowhere, whoever still has it. */
  giveUp: () => Promise<void>;
}

function browserAddress(subscription: PushSubscription): Address {
  return {
    endpoint: subscription.endpoint,
    toRequest: () => {
      const { endpoint, keys } = subscription.toJSON();
      const kind = deviceKind();
      return {
        endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth },
        platform: kind === "Android" ? "android" : kind === "desktop" ? "desktop" : "ios",
      } as DeviceRequest;
    },
    isOurs: () => hasOurKey(subscription),
    giveUp: async () => void (await subscription.unsubscribe()),
  };
}

/** Firebase makes the token when it is first asked for, and gives the same one until it is dropped. */
async function phoneAddress(): Promise<Address> {
  const { token } = await askPhone<{ token: string }>("token");
  const endpoint = `fcm:${token}`;
  return { endpoint, toRequest: () => ({ endpoint, platform: "android" }), isOurs: () => true, giveUp: () => askPhone("dropToken") };
}

/** The address of this device, if it has one. `readOwner` tells whether the app ever made one. */
async function findAddress(): Promise<Address | null> {
  if (isPhoneApp()) return readOwner() === null ? null : phoneAddress();
  const worker = await navigator.serviceWorker?.getRegistration();
  const subscription = await worker?.pushManager?.getSubscription();
  return subscription ? browserAddress(subscription) : null;
}

async function makeAddress(): Promise<Address> {
  if (isPhoneApp()) return phoneAddress();
  const worker = await registration();
  return browserAddress(await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() }));
}

/** Takes away what is still shown for the person who had this device. */
async function closeShown(): Promise<void> {
  if (isPhoneApp()) return askPhone("clear");
  const worker = await navigator.serviceWorker?.getRegistration();
  for (const shown of (await worker?.getNotifications()) ?? []) shown.close();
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

/**
 * Whether this device can ring. `isReady` is what the server knows, which is about all devices of the person. For the
 * Android app that is not enough: a browser on the same phone may be the one that is saved.
 */
export const isReadyHere = (isReady: boolean): boolean =>
  isReady && (!isPhoneApp() || (phonePermission() === "granted" && readOwner() !== null));

/** Tabs share one subscription, so they change it one after the other. */
const alone = (work: () => Promise<void>): Promise<void> =>
  "locks" in navigator ? navigator.locks.request("maaya.push", work) : work();

async function giveUp(address: Address): Promise<void> {
  await closeShown();
  await address.giveUp();
}

/**
 * Subscribes this device, once notifications are allowed, and saves it. An address that was made for another person
 * is never used again: that person may have left without a word, for example when the session ended, and the server
 * would still ring it for them. `person` is whoever is on the page when it begins, and all of it is for them.
 */
export const subscribe = (person: string | null): Promise<void> => alone(async () => {
  if (!isPhoneApp()) await registration();
  const { owner, canRingApp } = await requestFor(person)<DeviceStates>("GET", "/devices", undefined, { staysHere: true });
  if (isPhoneApp() && !canRingApp) {
    isOff = true;
    await readPhone();   // tells the page, which then says that only the open app rings
    throw new Error("the server cannot ring the app");
  }
  let address = await findAddress();
  if (address && !(address.isOurs() && readOwner() === owner)) {
    await giveUp(address);
    address = null;
  }
  address ??= await makeAddress();
  keepOwner(owner);
  const isSaved = await requestFor(owner)<DeviceSaved>("POST", "/devices", address.toRequest(), { staysHere: true }).then(() => true, (error: unknown) => {
    if (error instanceof ApiError && error.code === "OTHER_PERSON") return false;
    throw error;
  });
  if (isSaved) return;
  // Somebody else signed in meanwhile, in another tab.
  await giveUp(address);
  throw new Error("another person");
});

/**
 * Sends the address again if there is one. That repairs one that got lost, or that belongs to somebody else. When
 * notifications are turned off in the settings of the phone, the Android app takes its address off the server instead:
 * Firebase would go on taking the rings, and the browser of that phone would stay quiet for an app that shows nothing.
 */
export async function repair(person: string | null): Promise<void> {
  const state = permission();
  if (isPhoneApp() && (state === "denied" || state === "default")) return forget(person);
  if (state !== "granted") return;
  if (!isPhoneApp()) await registration();
  if (await findAddress()) await subscribe(person);
}

/**
 * After the data of this person is gone. The server has no address of theirs any more, so only this device has to let
 * go of it. An address that somebody else has got meanwhile stays.
 */
export const forgetAddress = (owner: string): Promise<void> => alone(async () => {
  const whose = readOwner();
  if (whose !== null && whose !== owner) return;
  const address = await findAddress();
  if (address) await giveUp(address);
  localStorage.removeItem(OWNER);
});

const LEAVE_MS = 3_000;

/**
 * Stops rings on this device for the person who is leaving. The next person gets a new address.
 * If the server cannot be told, the address itself is given up, so a ring to it goes nowhere. Unless somebody else is
 * signed in by now: then the address is theirs.
 */
export const forget = (person: string | null): Promise<void> => alone(async () => {
  const address = await findAddress();
  if (!address) return;
  await closeShown();
  const { endpoint } = address;
  await requestFor(person)<void>("DELETE", "/devices", { endpoint }, { staysHere: true, limitMs: LEAVE_MS }).catch(async (error: unknown) => {
    if (!(error instanceof ApiError && error.code === "OTHER_PERSON")) await address.giveUp();
  });
});
