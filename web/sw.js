// Offline cache for booth use. Network first (so a deploy never mixes old and new modules),
// cache when the network is down or slower than 1.5 s (flaky event Wi-Fi).
const CACHE = 'peek-v3';
const FILES = ['./', 'index.html', 'board.html', 'manifest.webmanifest', 'src/engine.js', 'src/game.js', 'src/store.js', 'src/board.js', 'src/csv.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const net = fetch(e.request).then(r => {
    if (r.ok) {
      const copy = r.clone(), put = caches.open(CACHE).then(c => c.put(e.request, copy));
      try { e.waitUntil(put); } catch { /* response already sent from cache; the put still runs */ }
    }
    return r;
  });
  const cached = () => caches.match(e.request, { ignoreSearch: true });
  const slow = new Promise(res => setTimeout(res, 1500)).then(cached);
  e.respondWith(Promise.race([net, slow.then(hit => hit || net)]).catch(() => cached().then(hit => hit || Response.error())));
});
