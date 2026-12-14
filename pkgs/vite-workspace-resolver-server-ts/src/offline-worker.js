// @io-wall-ok network storage
const prefix = 'offline-play-';
const name = prefix + release.version;
const paths = new Set(release.paths);

async function prepare() {
  const page = await fetch('/', { cache: 'no-store', credentials: 'omit' });
  if (!page.ok || !(await page.clone().text()).includes(release.entry)) {
    throw new Error('Release changed during download');
  }
  const cache = await caches.open(name);
  try {
    await cache.addAll(
      release.paths.map(
        (path) =>
          new Request(path, {
            credentials: 'omit',
            cache: path.startsWith('/assets/') ? 'default' : 'reload',
          })
      )
    );
    await cache.put('/', page);
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
}

self.addEventListener('install', (event) => event.waitUntil(prepare()));

self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== name) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  )
);

async function cached(path) {
  const response = await caches.match(path, {
    cacheName: name,
    ignoreVary: true,
  });
  if (!response) throw new Error('Offline file unavailable');
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (paths.has(path) && (!url.search || path.startsWith('/sql-workers/'))) {
    event.respondWith(cached(path).catch(() => fetch(request)));
    return;
  }
  if (
    request.mode === 'navigate' &&
    request.destination === 'document' &&
    !/^\/(api|sso-callback|assets|sql-workers|\.well-known)(\/|$)/.test(path) &&
    !path.includes('.')
  ) {
    event.respondWith(cached('/').catch(() => fetch(request)));
  }
});

self.addEventListener('message', (event) => {
  if (event.data === 'apply-game-update') event.waitUntil(self.skipWaiting());
});
