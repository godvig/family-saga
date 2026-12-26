/* Släktsagan service worker: makes the app installable and usable offline.
   - Pages: network first, so a new version shows up as soon as you are online. Each page is stored under
     its own address; only the app's own page is stored as, and offline answered with, the app shell.
   - Own files and libraries from CDNs: served from cache, refreshed in the background.
   - The example's portraits are left to the browser: opening the example stores nothing here, and without a
     connection its cards show initials.
   - Supabase (shared trees) is never cached: that data is always fetched live. */
const CACHE = 'klansagan-v52'; // old prefix kept on purpose; bump the number to refresh the app shell
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/ibm-plex-sans-latin-400-normal.woff2', 'fonts/ibm-plex-sans-latin-500-normal.woff2', 'fonts/ibm-plex-sans-latin-600-normal.woff2', 'fonts/fraunces-latin-opsz-normal.woff2',
  'vendor/d3-7.9.0.min.js', 'vendor/topojson-client-3.1.0.min.js'];
// vendor/heic2any (1.3 MB) is only fetched when someone adds a HEIC photo, and cached then.

const PORTRAITS = new URL('examples/portraits/', location.href).pathname;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return;

  if (req.mode === 'navigate') {
    const home = new URL('./', location.href).pathname; // where the app is served from: / on släktsagan.se
    const page = url.pathname === home || url.pathname === home + 'index.html' ? 'index.html' : url.pathname; // without ?…
    e.respondWith(fetch(req)
      .then(res => {
        // Not an error page, nor a picture or film opened by its address.
        if (res.ok && /^text\/html/i.test(res.headers.get('content-type'))) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(page, copy))); }
        return res;
      })
      .catch(() => caches.match(page).then(hit => hit || Response.error())));
    return;
  }

  const ours = url.origin === location.origin;
  const lib = /cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/.test(url.hostname);
  if (!ours && !lib) return;
  if (ours && url.pathname.startsWith(PORTRAITS)) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req);
    const fresh = fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || fresh;
  }));
});
