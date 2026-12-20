'use strict';
// BÖVI Hub: App-Hülle offline verfügbar (Videos liegen in "boevi-hub-media", das bleibt unberührt)
const V = 'boevi-hub-shell-v19';
const SHELL = ['./', 'index.html', 'hub.css', 'clubs.js', 'hub-files.js', 'hub-spiel.js', 'hub-szenen.js', 'hub.js', 'logo.png', 'hub-icon-180.png', 'hub-icon-512.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('boevi-hub-shell-') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/media/')) return;
  // erst Netz (immer aktuell), ohne Netz aus dem Speicher
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(V).then((c) => c.put(new Request(u.origin + u.pathname), cp)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
