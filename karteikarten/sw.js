// Service Worker: macht die App offline nutzbar.
// Nach jeder Änderung an den Dateien diese Nummer erhöhen, sonst bleibt die alte Version aktiv.
const VERSION = 5;

const PREFIX = 'tuerkisch-karteikarten-';
const CACHE = PREFIX + VERSION;
const DATEIEN = [
  './index.html', './style.css', './app.js', './logik.js', './db.js', './stimme.js',
  './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './icon-maskable.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', (e) => {
  // Nur alte Caches dieser App löschen. Die Karten liegen in IndexedDB und bleiben unberührt.
  e.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'aktualisieren') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const ziel = request.mode === 'navigate' ? './index.html' : request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(ziel, { ignoreSearch: true })) ?? fetch(request);
  })());
});
