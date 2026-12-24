// Keeps the app's own files on this device, so that it opens without a network, and at once with little signal. What it has to say then is
// kept by the page: public/js/api.js, public/js/workouts.js.
//
// A cache for each version of the app, named after it, with its page "/" put there last: a version is there whole or not at all.
const NAME = 'palestra-'
const PATIENCE = 3000 // for the page, before opening the one kept here

self.addEventListener('install', (e) => e.waitUntil(fetch('/').then(keep).then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (e.request.mode !== 'navigate') return e.respondWith(caches.match(e.request).then((saved) => saved ?? fetch(e.request)))
  const page = fetch(e.request)
  e.waitUntil(page.then((res) => keep(res.clone())).catch(() => {}))
  // To log in the network has to answer, however long it takes.
  e.respondWith(url.searchParams.has('accesso') ? page : opened(page))
})

/** The page of the server, or the one kept here when it does not come, or something else comes in its place. */
async function opened(page) {
  const saved = await caches.match('/')
  if (!saved) return page
  return Promise.race([page.then((res) => (res.status > 499 ? saved : res), () => saved), new Promise((done) => setTimeout(done, PATIENCE, saved))])
}

/** Keeps the version a page is of, with everything it needs. */
async function keep(page) {
  // Not the login, that comes in its place.
  const [, version] = /\/v\/([\w-]+)\/js\/app\.js/.exec(page.ok && page.type === 'basic' && !page.redirected ? await page.clone().text() : '') ?? []
  if (!version) throw new Error('not a page of the app')
  const cache = await caches.open(NAME + version)
  if (!await cache.match('/')) {
    const files = await (await fetch(`/v/${version}/files.json`)).json()
    // Updated between one request and the other: the next page is of the new version.
    if (!files.includes(`/v/${version}/js/app.js`)) throw new Error('another version')
    await cache.addAll(files)
    await cache.put('/', page)
  }
  for (const name of await caches.keys()) if (name.startsWith(NAME.slice(0, -1)) && name !== NAME + version) await caches.delete(name)
}

// The end of a rest, sent by the server (server/push.js). With the app in sight its own clock says it.
self.addEventListener('push', (e) => {
  const { title, body } = e.data.json()
  e.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (pages.some((p) => p.visibilityState === 'visible')) return
    await self.registration.showNotification(title, { body, tag: 'recupero', renotify: true, vibrate: [250, 120, 250, 120, 250], icon: '/icons/icon-192.png', badge: '/icons/badge.png' })
  })())
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([page]) => (page ? page.focus() : self.clients.openWindow('/'))))
})
