// Keeps the whole app on the device, so it opens with no internet. Songs are not kept here.
const CACHE = 'zamar-108b03e7847b', FILES = ["./", "app.css", "app.js", "chart.js", "hanken-grotesk.woff2", "icon-180.png", "icon-192.png", "icon-512.png", "ink.js", "local.js", "manifest.webmanifest", "music.js", "pdf.js", "pdf.worker.js", "planning.js", "tempo.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('zamar-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'go') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request)));
});
