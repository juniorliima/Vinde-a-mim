// Vinde a Mim: recebe a palavra do dia e mostra a notificação no celular.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Vinde a mim', {
    body: d.body || 'A palavra de hoje chegou.',
    icon: 'icone-192.png',
    badge: 'icone-192.png',
    tag: d.tag || 'palavra',
    data: { url: d.url || './' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil((async () => {
    const abertos = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of abertos) {
      if ('focus' in c) { try { await c.navigate(url); } catch (x) {} return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
