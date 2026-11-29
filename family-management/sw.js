// Service worker: menerima Web Push dan membuka halaman modul saat notifikasi diklik.
// Tidak melakukan caching (aplikasi selalu memuat versi terbaru).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {}); // pass-through; diperlukan agar PWA dapat dipasang di beberapa browser

const asset = (rel) => new URL(rel, self.registration.scope).href;

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Family Management', {
    body: data.body || '',
    tag: data.tag || undefined,
    icon: asset('assets/images/icon-192.png'),
    badge: asset('assets/images/icon-192.png'),
    data: { module: data.module || 'dashboard' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const module = String(event.notification.data?.module || 'dashboard');
  const url = asset(`pages/${/^[a-z-]+$/.test(module) ? module : 'dashboard'}.html`);
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const open = windows.find((w) => w.url.startsWith(self.registration.scope));
    if (open) return open.focus().then(() => ('navigate' in open ? open.navigate(url) : undefined));
    return self.clients.openWindow(url);
  }));
});
