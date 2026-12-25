/** What kind of device this is. An iPad says it is a Mac, but no Mac has a touch screen. */
export function deviceKind(): "iPhone" | "iPad" | "Android" | "desktop" {
  const agent = navigator.userAgent;
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "iPad";
  return /Android/.test(agent) ? "Android" : "desktop";
}

/** Whether the app was opened from the Home Screen. */
export const isInstalled = (): boolean =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** iPhones and iPads allow notifications only in the installed app. */
export const mustInstallFirst = (): boolean => ["iPhone", "iPad"].includes(deviceKind()) && !isInstalled();
