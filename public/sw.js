// Shows a push and opens the app on a tap. Anyone can read this file, so it says nothing about the product.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let n = {};
  try { n = event.data.json().notification ?? {}; } catch { /* show the default below */ }
  const options = {
    body: n.body ?? 'Open the app.', lang: n.lang ?? 'en', icon: '/icons/icon-192.png', badge: '/icons/badge-96.png',
    data: { url: n.navigate ?? '/app/home' }, requireInteraction: true, vibrate: [400, 200, 400, 200, 400],
  };
  if (n.tag) Object.assign(options, { tag: n.tag, renotify: true });
  // Always show something. Safari takes the subscription away after silent pushes.
  if (!n.silent) return event.waitUntil(self.registration.showNotification(n.title ?? 'Maaya', options));
  event.waitUntil((async () => {
    // Takes the place of an older one without a sound. With a page in view even that is not needed.
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (pages.some((page) => page.visibilityState === 'visible')) {
      for (const old of await self.registration.getNotifications({ tag: n.tag })) old.close();
      return;
    }
    const { vibrate: _, ...rest } = options;
    await self.registration.showNotification(n.title ?? 'Maaya', { ...rest, silent: true, renotify: false, requireInteraction: false });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/app/home', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const pathOf = (page) => new URL(page.url).pathname;
    // Any other page of the site would not react, so then the app opens in a new window.
    const page = pages.find((one) => pathOf(one) === '/app/live') ?? pages.find((one) => pathOf(one).startsWith('/app/'));
    if (!page) return self.clients.openWindow(url.href);
    page.postMessage({ type: 'open', path: url.pathname + url.search });
    return page.focus();
  })());
});
