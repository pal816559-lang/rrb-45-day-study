/* RRB 45-Day Study App — service worker
   20261218104326, ["./", "./index.html", "./app.css", "./app.js", "./book.css", "./manifest.webmanifest", "./data/index.json", "./data/glossary.json", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png", "./icons/favicon-32.png"] and ["./data/qbank.json", "./data/day01.json", "./data/day02.json", "./data/day03.json", "./data/day04.json", "./data/day05.json", "./data/day06.json", "./data/day07.json", "./data/day08.json", "./data/day09.json", "./data/day10.json", "./data/day11.json", "./data/day12.json", "./data/day13.json", "./data/day14.json", "./data/day15.json", "./data/day16.json", "./data/day17.json", "./data/day18.json", "./data/day19.json", "./data/day20.json", "./data/day21.json", "./data/day22.json", "./data/day23.json", "./data/day24.json", "./data/day25.json", "./data/day26.json", "./data/day27.json", "./data/day28.json", "./data/day29.json", "./data/day30.json", "./data/day31.json", "./data/day32.json", "./data/day33.json", "./data/day34.json", "./data/day35.json", "./data/day36.json", "./data/day37.json", "./data/day38.json", "./data/day39.json", "./data/day40.json", "./data/day41.json", "./data/day42.json", "./data/day43.json", "./data/day44.json", "./data/day45.json", "./assets/book/blast_furnace.jpg", "./assets/book/desiccator_balance.jpg", "./assets/book/glassware_basic.jpg", "./assets/book/impact_ndt.jpg", "./assets/book/metallography.jpg", "./assets/book/oil_oes.jpg", "./assets/book/safety_ph.jpg", "./assets/book/titration_glassware.jpg", "./assets/book/titration_gravimetric.jpg", "./assets/book/utm_hardness.jpg"] are injected by build/build_pwa.py

   Fast first load: only the app shell is precached before activation.
   The 45 day files, question bank and images are warmed in the background
   (4 at a time) and also cached on demand as the user reads. */

const VERSION = '20261218104326';
const CACHE = 'rrb45-' + VERSION;
const CORE = ["./", "./index.html", "./app.css", "./app.js", "./book.css", "./manifest.webmanifest", "./data/index.json", "./data/glossary.json", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png", "./icons/favicon-32.png"];
const REST = ["./data/qbank.json", "./data/day01.json", "./data/day02.json", "./data/day03.json", "./data/day04.json", "./data/day05.json", "./data/day06.json", "./data/day07.json", "./data/day08.json", "./data/day09.json", "./data/day10.json", "./data/day11.json", "./data/day12.json", "./data/day13.json", "./data/day14.json", "./data/day15.json", "./data/day16.json", "./data/day17.json", "./data/day18.json", "./data/day19.json", "./data/day20.json", "./data/day21.json", "./data/day22.json", "./data/day23.json", "./data/day24.json", "./data/day25.json", "./data/day26.json", "./data/day27.json", "./data/day28.json", "./data/day29.json", "./data/day30.json", "./data/day31.json", "./data/day32.json", "./data/day33.json", "./data/day34.json", "./data/day35.json", "./data/day36.json", "./data/day37.json", "./data/day38.json", "./data/day39.json", "./data/day40.json", "./data/day41.json", "./data/day42.json", "./data/day43.json", "./data/day44.json", "./data/day45.json", "./assets/book/blast_furnace.jpg", "./assets/book/desiccator_balance.jpg", "./assets/book/glassware_basic.jpg", "./assets/book/impact_ndt.jpg", "./assets/book/metallography.jpg", "./assets/book/oil_oes.jpg", "./assets/book/safety_ph.jpg", "./assets/book/titration_glassware.jpg", "./assets/book/titration_gravimetric.jpg", "./assets/book/utm_hardness.jpg"];

function cacheOne(cache, url) {
  return cache.add(new Request(url, { cache: 'reload' })).catch(() => null);
}

// Download a list with limited concurrency so the phone stays responsive.
async function warm(urls, limit) {
  const cache = await caches.open(CACHE);
  let i = 0;
  async function worker() {
    while (i < urls.length) {
      const url = urls[i++];
      const hit = await cache.match(url);
      if (!hit) await cacheOne(cache, url);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, urls.length) }, worker));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(CORE.map((url) => cacheOne(cache, url))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'WARM') {
    // Page asks us to cache remaining days/questions/images in the background.
    const job = warm(REST, 3);
    if (event.waitUntil) event.waitUntil(job);
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // Page navigations: cache first (instant opens), refresh in background.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match('./index.html');
      const network = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        }
        return res;
      }).catch(() => null);
      return cached || network || caches.match('./');
    })());
    return;
  }

  // Everything else: cache first, refresh in background.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
