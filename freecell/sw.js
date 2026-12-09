const CACHE_PREFIX = 'ps-web-games-freecell-shell-'
// Bump this revision with any app shell or install asset change.
const CACHE_NAME = CACHE_PREFIX + 'v5'
const scope = new URL(self.registration.scope)
const indexUrl = new URL('index.html', scope).href
const shellUrls = new Set([
  'index.html',
  'styles.css',
  'board-view.js',
  'court-art.js',
  'engine.js',
  'position.js',
  'win-effects.js',
  'main.js',
  'storage.js',
  'pwa.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
].map(path => new URL(path, scope).href))

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    await cache.addAll([...shellUrls].map(url => new Request(url, { cache: 'reload' })))
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'freecell:activate-update') {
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

  if (!appNavigation && !shellUrls.has(assetUrl)) return

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(appNavigation ? indexUrl : assetUrl)
    return cached ?? fetch(request)
  })())
})
