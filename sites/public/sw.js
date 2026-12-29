/* Bot Work site-group service worker (D-16).
      Cache discipline (lessons from v0.3.1/v0.5.1): cache names carry versions and activation clears all old caches;
      only ?v= versioned static assets and icons/brand images are cached; HTML and APIs always go to the network
      (server no-store), so an old shell can never sit on top of a new version. sw.js itself is served by the server with no-cache
      so updates arrive in time. The cache name follows CSS_V in src/chrome.js (the app.css version),
      NOT ASSET_V: since the 2026-11-22 decoupling it increments only when app.css itself changes, so a
      JS/HTML-only release no longer wipes this cache or the precached stylesheet with it. The app.css
      PRECACHE entry below must carry the same CSS_V literal (pinned by tests). */
const CACHE = 'bw-20261229-loop362';
/* loopfix3: icons leave precache (512/192 were the heaviest
   install payload); they still runtime-cache on first use. */
const PRECACHE = ['/logo.jpg', '/app.css?v=20261229-loop362', '/v2.js?v=20261229-loop362', '/nav-registry.js?v=20261229-loop362', '/offline.html?v=20261229-loop362']; /* loopcont8 offline navigation fallback */

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      /* loopcont24: addAll is all-or-nothing — one precache 404
         (mid-deploy asset skew) lost the offline page too. Cache
         each entry on its own; failures just miss that entry. */
      .then((c) => Promise.all(PRECACHE.map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  let url;
  try { url = new URL(e.request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  /* loopnight16: 'v=' anywhere in the query matched ?xv=/ ?q=v= shapes;
     and a Range request must never be answered from / written to the
     cache (a stored 206 slice would poison the versioned URL). */
  if (e.request.headers.has('range')) return;
  const versioned = /^\/(app\.css|app\.js|ui\.js|bw-motion\.js|agent-chat\.js|sheet\.js|group-chat\.js|miniapp\.js|e2ee-core\.js|e2ee-dm\.js|morph\.js|navfollow\.js|paste-md\.js|bw-group\.js|phase1a\.js|phase45\.js|phase69\.js|spaces\.js|composer-segments\.js|voice-call\.js|four-surfaces\.js|p0-panels\.js|v2\.js|nav-registry\.js|connectors\.js|market\.js|qr\.js|offline\.html)$/.test(url.pathname) && /[?&]v=/.test(url.search);
  const asset = versioned || /^\/(logo\.jpg|icon-192-v2\.png|icon-512-v2\.png|icon-512-maskable-v2\.png|icon-180-v2\.png)$/.test(url.pathname);
  if (!asset) {
    /* loopcont8: navigations still go to the network first (HTML is
       no-store, an old shell must never sit on a new version), but a
       network FAILURE used to land the installed PWA on the browser's
       error page with no way back. Serve the precached offline page
       only then; it reloads itself when connectivity returns. */
    if (e.request.mode === 'navigate') {
      e.respondWith(fetch(e.request).catch(() =>
        caches.match('/offline.html?v=20261229-loop362').then((hit) => hit || Response.error())));
    }
    return;
  }
  e.respondWith(
    caches.match(e.request).catch(() => null).then((hit) => hit || fetch(e.request).then((res) => { /* loopnight50: a broken cache store must fall back to network, not fail the asset */
      // combo1: never cache an error response under a versioned URL —
      // a 502 during deploy would otherwise be served cache-first
      // forever under the new version name.
      /* loopnight18: a 200 HTML error/challenge page under a
         versioned .js/.css URL would be cached cache-first forever.
         Cache only plausible asset content types. */
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      const ctOk = versioned ? /(javascript|ecmascript|text\/css|text\/html)/.test(ct) : /^image\//.test(ct); /* loopcont8 offline.html */
      if (res.status === 200 && ctOk) { /* loopnight16: 206 is ok too */
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }))
  );
});

/* loopnight81: device notifications shown via the registration
   (Android has no Notification constructor) must land somewhere —
   focus the open app, else open it. */
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      /* loopcont24: land on the notification's own same-origin
         path when it carries one, not always the root. */
      const dest = e.notification.data && typeof e.notification.data.url === 'string' ? e.notification.data.url : '';
      return self.clients.openWindow(dest.startsWith('/') && !dest.startsWith('//') ? dest : '/');
    }).catch(() => {})
  );
});
