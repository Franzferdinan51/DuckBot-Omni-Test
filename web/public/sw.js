const CACHE = 'duckbot-omni-v3';
const CORE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/avatars/catalog.json'
];

async function precache(cache) {
  await cache.addAll(CORE).catch(() => undefined);
  // Hashed Vite bundles change every build; discover them from index.html so a
  // newly installed PWA can still open offline after its first online visit.
  try {
    const response = await fetch('/index.html', { cache: 'no-store' });
    if (!response.ok) return;
    const html = await response.text();
    const assets = new Set();
    for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
      assets.add(match[1]);
    }
    if (assets.size > 0) {
      await cache.addAll([...assets]).catch(() => undefined);
    }
  } catch {
    // Offline install is best-effort; the runtime fetch handler still caches.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => precache(cache)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) {
    return;
  }
  // Network-first for documents so updates land immediately; cache-first for static assets.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html').then((hit) => hit || Response.error()))
    );
    return;
  }
  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok && sameOrigin(url)) {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      });
    })
  );
});

function sameOrigin(url) {
  return url.origin === self.location.origin;
}
