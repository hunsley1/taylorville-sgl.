/* TGSL Web Push: no caching or fetch interception. */
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  let p = {};
  try { p = event.data.json(); } catch (_) {}
  const title = typeof p.title === 'string' ? p.title : 'TGSL tee time update';
  const body = typeof p.body === 'string' ? p.body : 'Open the calendar for the latest schedule.';
  event.waitUntil(self.registration.showNotification(title, {
    body, icon: new URL('icons/tgsl-192.png', self.registration.scope).href,
    tag: typeof p.tag === 'string' ? p.tag : 'tgsl-booking-update',
    data: { url: new URL('booking.html', self.registration.scope).href }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL('booking.html', self.registration.scope).href;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    for (const client of tabs) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
