const CACHE_NAME = 'tasks-done-v3';

const scopeUrl = (path) => new URL(path, self.registration.scope).toString();

const PRECACHE_PATHS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_PATHS.map(scopeUrl)))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('tasks-done-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Navegación SPA: network-first con fallback a index.html en caché
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(scopeUrl('./index.html'), copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(scopeUrl('./index.html')).then((hit) => {
            if (hit) return hit;
            return caches
              .match(scopeUrl('./'))
              .then((rootHit) => rootHit || new Response('', { status: 503, statusText: 'Offline' }));
          })
        )
    );
    return;
  }

  // No cachear el propio Service Worker ni el manifiesto de forma obsoleta
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/manifest.webmanifest')) {
    event.respondWith(
      fetch(request).catch(
        () => caches.match(request).then((hit) => hit || new Response('', { status: 503, statusText: 'Offline' }))
      )
    );
    return;
  }

  const isStaticAsset =
    url.pathname.includes('/assets/') || url.pathname.includes('/icons/');
  if (!isStaticAsset) {
    event.respondWith(
      fetch(request).catch(
        () => caches.match(request).then((hit) => hit || new Response('', { status: 503, statusText: 'Offline' }))
      )
    );
    return;
  }

  // Assets estáticos del mismo origen: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || new Response('', { status: 503, statusText: 'Offline' }));
      return cached || networkFetch;
    })
  );
});
