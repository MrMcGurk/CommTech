/* Keeps a copy of the app on the device so it opens without internet.
   Online, files always come from the site first, so an edit you publish shows up on the next load with nothing to
   change here. Only add to FILES when the app gains a file (the tests check this list).
   Projects are not stored here; they live in the browser's database (js/db.js). */
'use strict';
const CACHE = 'backlot-app-1';
const FILES = [
  './', 'config.js', 'manifest.webmanifest', 'css/app.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'lib/htm-preact.umd.js', 'lib/firebase-app-compat.js', 'lib/firebase-database-compat.js',
  'js/install.js', 'js/core.js', 'js/script.js', 'js/pdf.js', 'js/db.js', 'js/sync.js', 'js/ui.js', 'js/project.js', 'js/figures.js', 'js/pad.js', 'js/sample.js',
  'js/editor.js', 'js/view-script.js', 'js/view-scenes.js', 'js/view-boards.js', 'js/view-places.js', 'js/view-schedule.js', 'js/app.js',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-latin-700-normal.woff2',
  'fonts/barlow-semi-condensed-latin-600-normal.woff2', 'fonts/barlow-semi-condensed-latin-700-normal.woff2',
  'fonts/courier-prime-latin-400-normal.woff2', 'fonts/courier-prime-latin-400-italic.woff2', 'fonts/courier-prime-latin-700-normal.woff2', 'fonts/courier-prime-latin-700-italic.woff2',
  'fonts/courier-prime-latin-ext-400-normal.woff2', 'fonts/courier-prime-latin-ext-400-italic.woff2', 'fonts/courier-prime-latin-ext-700-normal.woff2', 'fonts/courier-prime-latin-ext-700-italic.woff2',
];
const url = (f) => new URL(f, self.registration.scope).href;
const WAIT = 4000; // a connection slower than this counts as none
let skipUntil = 0; // after one failure, go straight to the copy for a moment instead of waiting on every file

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(url(f), { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  // Other pages on this site share the same storage, so only ever remove Backlot's own old copies.
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('backlot-app-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/* GitHub Pages lets browsers reuse a file for ten minutes without asking. Dropping that keeps a page from
   mixing old and new files just after you publish. */
const fresh = (res) => { const h = new Headers(res.headers); h.set('Cache-Control', 'no-cache'); return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h }); };
async function answer(key, e) {
  const cache = await caches.open(CACHE), kept = await cache.match(key);
  if (kept && Date.now() < skipUntil) return kept;
  const stop = new AbortController(), timer = kept && setTimeout(() => stop.abort(), WAIT);
  try {
    const res = await fetch(key, { cache: 'no-cache', signal: stop.signal });
    if (res.ok && !res.redirected) { e.waitUntil(cache.put(key, res.clone()).catch(() => {})); return res; }
    return kept || res;
  } catch (err) {
    if (!kept) throw err;
    skipUntil = Date.now() + 5000;
    return kept;
  } finally { clearTimeout(timer); }
}
const known = new Set(FILES.map(url));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  let key = u.origin + u.pathname;
  if (key === url('index.html')) key = url('./');
  if (known.has(key)) e.respondWith(answer(key, e).then(fresh));
});
