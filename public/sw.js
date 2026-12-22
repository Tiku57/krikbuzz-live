const version = 'krikbuzz-3'
const shell = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/cricket.js',
  '/stats.js',
  '/render.js',
  '/icons.svg',
  '/mark.svg',
  '/ind.svg',
  '/aus.svg',
  '/batter.jpg',
  '/inter.woff2',
  '/space.woff2',
  '/app.webmanifest',
]
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((c) => c.addAll(shell))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('krikbuzz-') && k !== version)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (
    url.origin !== location.origin ||
    !shell.includes(url.pathname) ||
    e.request.method !== 'GET'
  )
    return
  e.respondWith(
    fetch(e.request)
      .then(async (r) => {
        if (r.ok)
          await (await caches.open(version)).put(url.pathname, r.clone())
        return r
      })
      .catch(() => caches.match(url.pathname)),
  )
})
self.addEventListener('push', (e) =>
  e.waitUntil(
    self.registration.showNotification('Wicket!', {
      body: e.data.json().body,
      icon: '/mark.svg',
    }),
  ),
)
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(clients.openWindow('/'))
})
