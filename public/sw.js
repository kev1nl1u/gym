// Keeps a copy of the app's own files, so it opens (and can say what is wrong)
// even when the network is missing. The network always wins; data is never cached.
const CACHE = 'palestra'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    try {
      const res = await fetch(e.request)
      // Login redirects are not `ok`: they go to the browser, never to the cache.
      if (res.ok && res.type === 'basic' && !res.redirected) {
        await cache.put(url.pathname, res.clone())
        if (url.pathname.endsWith('/js/app.js')) e.waitUntil(forget(cache, url.pathname.slice(0, -'js/app.js'.length)))
      }
      return res
    } catch (err) {
      const saved = await cache.match(e.request.mode === 'navigate' ? '/' : url.pathname)
      if (saved) return saved
      throw err
    }
  })())
})

/** Drops the files of the versions before this one. */
async function forget(cache, current) {
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url)
    if (/^\/(v|js|vendor)\/|^\/style\.css$/.test(pathname) && !pathname.startsWith(current)) await cache.delete(url)
  }
}
