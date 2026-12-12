/*
 * Orknux's service worker: shows what the server pushes - an agent's reminder,
 * an issue assigned, a task waiting - as the device's own notification, and
 * opens the page it is about when pressed.
 *
 * It does nothing else. No caching, no offline copy of the interface: a
 * worker that served pages from a cache would go on serving the previous
 * release after an upgrade, and that is a bug somebody has to find.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let said = {};
  try {
    said = event.data ? event.data.json() : {};
  } catch {
    said = { body: event.data ? event.data.text() : '' };
  }
  const title = said.title || 'Orknux';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: said.body || '',
      tag: said.tag || undefined,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      data: { url: said.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // A tab of this installation already open is brought forward and taken there, rather than a second one opened.
      for (const client of open) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
