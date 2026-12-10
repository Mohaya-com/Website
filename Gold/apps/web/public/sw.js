/* عامل الخدمة: يعرض إشعارات Web Push ويفتح الشاشة المرتبطة عند الضغط. لا يخزّن الصفحات. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let n = {};
  try {
    n = event.data ? event.data.json() : {};
  } catch {
    n = { title: 'معيار', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(n.title || 'معيار', {
      body: n.body || '',
      // الوسم نفسه يستخدمه إشعار الصفحة المفتوحة، فلا يظهر الإشعار مرتين
      tag: n.id || undefined,
      lang: 'ar',
      dir: 'rtl',
      icon: '/icon.svg',
      badge: '/icon.svg',
      data: { url: n.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          return c.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
