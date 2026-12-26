import { isPhoneApp } from "./phone";

/** What kind of device this is. An iPad says it is a Mac, but no Mac has a touch screen. */
export function deviceKind(): "iPhone" | "iPad" | "Android" | "desktop" {
  const agent = navigator.userAgent;
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "iPad";
  return /Android/.test(agent) ? "Android" : "desktop";
}

/** Whether the app was opened from the Home Screen, or is our Android app. */
export const isInstalled = (): boolean =>
  isPhoneApp() || matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** iPhones and iPads allow notifications only in the installed app. */
export const mustInstallFirst = (): boolean => ["iPhone", "iPad"].includes(deviceKind()) && !isInstalled();

/** Apps that show a page inside themselves. None of them can install it, and most never notify. */
const HOSTS = /\b(?:FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|Line|MicroMessenger|Twitter|TikTok|musical_ly|Pinterest|GSA|Slack|Discord|Telegram)\b/i;

/** Whether another app shows this page inside itself, as far as its name tells. */
export function isInsideOtherApp(): boolean {
  if (isInstalled()) return false;
  const agent = navigator.userAgent;
  if (HOSTS.test(agent)) return true;
  if (deviceKind() === "Android") return /; wv\)/.test(agent);
  // Every real browser on an iPhone has this word in its name.
  return ["iPhone", "iPad"].includes(deviceKind()) && !/Safari\//.test(agent);
}
