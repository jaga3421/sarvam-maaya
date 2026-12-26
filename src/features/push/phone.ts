// Our Android app shows these same pages, and lets them ask the phone for a few things. The other side is
// android/app/src/main/java/com/maaya/coach/PhonePlugin.java. Used by the layout, so it reaches strangers too: keep
// product words out.

interface Bridge { getPlatform?: () => string; nativePromise?: <T>(plugin: string, method: string, options: object) => Promise<T> }
const bridge = (): Bridge | undefined => (globalThis as { Capacitor?: Bridge }).Capacitor;

type Answer = "granted" | "default" | "denied";
export interface PhoneState {
  /** Whether the app was built with an address at Firebase. */
  canRing: boolean;
  notifications: Answer; microphone: Answer;
  /** Whether a ring may fill the locked screen. Android 14 made that a permission of its own. */
  fullScreen: boolean;
}

/** Whether this page is inside our Android app. */
export const isPhoneApp = (): boolean => bridge()?.getPlatform?.() === "android" && !!bridge()?.nativePromise;

/** Fails when the app on this phone is older than the page and does not know the question. */
export function askPhone<T = void>(method: string, options: object = {}): Promise<T> {
  const ask = isPhoneApp() ? bridge()!.nativePromise! : null;
  return ask ? ask<T>("Phone", method, options) : Promise.reject(new Error("not in the app"));
}

let state: PhoneState | null = null;
const listeners = new Set<() => void>();
function keep(next: PhoneState): PhoneState {
  state = next;
  listeners.forEach((listener) => listener());
  return next;
}

const UNKNOWN: PhoneState = { canRing: false, notifications: "denied", microphone: "denied", fullScreen: true };

/** Reads what the phone allows. The answer is also kept for `phoneState`. */
export const readPhone = async (): Promise<PhoneState> => keep(await askPhone<PhoneState>("state").catch(() => UNKNOWN));
/** Asks the person for notifications and the microphone. */
export const allowPhone = async (): Promise<PhoneState> => keep(await askPhone<PhoneState>("allow").catch(() => UNKNOWN));

/** Null until the phone has answered, and in a browser. */
export const phoneState = (): PhoneState | null => state;
export const onPhoneState = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Mounted with the app layout. The person can change the answers in the settings of the phone at any time. */
export function watchPhone(): () => void {
  if (!isPhoneApp()) return () => {};
  const look = () => {
    if (document.visibilityState === "visible") void readPhone();
  };
  look();
  document.addEventListener("visibilitychange", look);
  return () => document.removeEventListener("visibilitychange", look);
}
