// Arif Chicken (አሪፍ ቺከን) — Flat Offline-First Service Worker
const CACHE_NAME = 'arif-chicken-v5';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './i18n.js',
  './data.js',
  './app.js',
  './manifest.json',
  './logo.svg',
  './arif-mark.png',
  './favicon.png',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './hero-chicken.jpg',
  './bucket-classic.jpg',
  './bucket-feast.jpg',
  './burger-crispy.jpg',
  './burger-cheddar.jpg',
  './combo-family.jpg',
  './dip-sauces.jpg',
  './drink-fizz.jpg',
  './drink-mango.jpg',
  './drink-tea.jpg',
  './drinks-trio.jpg',
  './loaded-fries.jpg',
  './side-coleslaw.jpg',
  './side-fries.jpg',
  './tenders-honey.jpg',
  './wings-golden.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || net;
    })
  );
});
