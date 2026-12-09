/* global self, caches */
function startClassicWorker(name, revision, files) {
  const prefix = `ps-web-games-${name}-shell-`
  const cacheName = prefix + revision
  const scope = new URL(self.registration.scope)
  const index = new URL('index.html', scope).href
  const core = [
    'index.html', 'main.js', 'engine.js', 'styles.css', 'manifest.webmanifest', 'icons/icon.svg',
    '../shared/classic-worker.js', '../shared/classic-game.js', '../shared/classic-game.css', '../shared/pwa.js',
  ]
  const resolve = paths => new Set(paths.map(path => new URL(path, scope).href))
  const shell = resolve([...core, ...files])
  const icons = resolve(['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'])

  self.addEventListener('install', event => {
    event.waitUntil((async () => {
      const cache = await caches.open(cacheName)
      const mode = self.registration.active ? 'reload' : 'default'
      await cache.addAll([...shell].map(url => new Request(url, { cache: mode })))
    })())
  })
  self.addEventListener('message', event => {
    if (event.data === 'activate-update') event.waitUntil(self.skipWaiting())
  })
  self.addEventListener('activate', event => {
    event.waitUntil((async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
      await self.clients.claim()
    })())
  })
  self.addEventListener('fetch', event => {
    const { request } = event
    if (request.method !== 'GET') return
    const url = new URL(request.url)
    const asset = url.origin + url.pathname
    const navigation = request.mode === 'navigate' && (asset === scope.href || asset === index)
    if (!navigation && !shell.has(asset) && !icons.has(asset)) return
    event.respondWith((async () => {
      const cache = await caches.open(cacheName)
      const cached = await cache.match(navigation ? index : asset)
      if (cached) return cached
      const response = await fetch(request)
      if (icons.has(asset) && response.ok) await cache.put(asset, response.clone()).catch(() => {})
      return response
    })())
  })
}
