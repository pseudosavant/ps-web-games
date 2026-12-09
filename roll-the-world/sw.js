const CACHE_PREFIX = 'ps-web-games-roll-the-world-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const SCOPE = new URL('./', self.location.href);
const SHELL = [
  './', './index.html', './styles.css', './ui.js', './game.js', './input.js', './view.js', './world.js', './models.js', './building-geometry.js',
  './prop-batches.js', './building-chunks.js', './level-design.js', './visual-effects.js', './minimap.js',
  './settings.js', './physics.js', './camera-system.js', './quality.js', './exploration.js', './sculpture.js', './audio.js', './guidance.js',
  './renderer.js', './frame-pacing.js', './motion-checks.js',
  './data/district.json', './vendor/three.module.js', './vendor/three.webgpu.js', './vendor/three.core.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './credits.html', './data/SOURCES.md', './data/ODbL-1.0.txt', './vendor/LICENSE',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL.map((path) => new Request(new URL(path, SCOPE), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname) || event.request.method !== 'GET') {
    event.respondWith(Response.error());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(event.request, { cache: 'no-cache' });
      if (response.ok && response.type === 'basic') await cache.put(event.request, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      const cached = await cache.match(event.request, { ignoreSearch: true });
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const index = await cache.match(new URL('./index.html', SCOPE));
        if (index) {
          if (url.pathname === SCOPE.pathname || url.pathname === new URL('./index.html', SCOPE).pathname) return index;
          return Response.redirect(SCOPE.href, 302);
        }
      }
      return Response.error();
    }
  })());
});
