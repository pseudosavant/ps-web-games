const prefix = 'ps-web-games-solitaire-shell-'
// Change this revision when the game shell or shared assets change.
const cacheName = prefix + 'v2'
const scope = new URL(self.registration.scope)
const index = new URL('index.html', scope).href
const shell = new Set([
  'index.html', 'styles.css', 'main.js', 'board-view.js', 'engine.js', 'position.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/back.svg',
  '../shared/card-art.js', '../shared/court-art.js', '../shared/deck.js', '../shared/pwa.js', '../shared/win-effects.js',
  '../shared/position-codec.js', '../shared/position-links.js',
].map(path => new URL(path, scope).href))
const icons = new Set(['icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png']
  .map(path => new URL(path, scope).href))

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
  const request = event.request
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
