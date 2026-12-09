const CACHE_PREFIX = 'ps-web-games-freecell-shell-'
// Bump this revision with any app shell or install asset change.
const CACHE_NAME = CACHE_PREFIX + 'v7'
const scope = new URL(self.registration.scope)
const indexUrl = new URL('index.html', scope).href
const shellUrls = new Set([
  'index.html',
  'styles.css',
  'board-view.js',
  '../shared/card-art.js',
  '../shared/court-art.js',
  '../shared/deck.js',
  '../shared/pwa.js',
  'engine.js',
  'position.js',
  '../shared/win-effects.js',
  'main.js',
  'storage.js',
  'pwa.js',
  'manifest.webmanifest',
  'icons/icon.svg',
].map(path => new URL(path, scope).href))
const installIcons = new Set([
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
].map(path => new URL(path, scope).href))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    const mode = self.registration.active ? 'reload' : 'default'
    await cache.addAll([...shellUrls].map(url => new Request(url, { cache: mode })))
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'freecell:activate-update' || event.data === 'activate-update') {
    event.waitUntil(self.skipWaiting())
  }
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys()
    await Promise.all(cacheNames
      .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const assetUrl = url.origin + url.pathname
  const appNavigation = request.mode === 'navigate' &&
    (assetUrl === scope.href || assetUrl === indexUrl)

  if (!appNavigation && !shellUrls.has(assetUrl) && !installIcons.has(assetUrl)) return

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(appNavigation ? indexUrl : assetUrl)
    if (cached) return cached

    const response = await fetch(request)
    if (installIcons.has(assetUrl) && response.ok) {
      await cache.put(assetUrl, response.clone()).catch(() => {})
    }
    return response
  })())
})
