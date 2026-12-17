// @io-wall-ok network storage platform
const prefix = 'offline-play-';
const name = prefix + release.version;
const paths = new Set(release.paths);

function isCorePath(path) {
  return (
    path === release.entry ||
    path.startsWith('/sql-workers/') ||
    /\/assets\/(startup|opening|index|fonts|sqlite-worker|sqlite3)-/.test(
      path
    ) ||
    path.endsWith('.css')
  );
}

function assetRequest(path) {
  return new Request(path, {
    credentials: 'omit',
    cache: path.startsWith('/assets/') ? 'default' : 'reload',
  });
}

async function prepare() {
  const page = await fetch('/', { cache: 'no-store', credentials: 'omit' });
  if (!page.ok || !(await page.clone().text()).includes(release.entry)) {
    throw new Error('Release changed during download');
  }
  const cache = await caches.open(name);
  const corePaths = [];
  const deferredPaths = [];
  for (const path of release.paths) {
    if (isCorePath(path)) corePaths.push(path);
    else deferredPaths.push(path);
  }
  try {
    await cache.addAll(corePaths.map(assetRequest));
    await cache.put('/', page);
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  await Promise.allSettled(
    deferredPaths.map((path) => cache.addAll([assetRequest(path)]))
  );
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

function isDocumentNavigate(request, path) {
  return (
    request.mode === 'navigate' &&
    request.destination === 'document' &&
    !/^\/(api|sso-callback|assets|sql-workers|\.well-known)(\/|$)/.test(path) &&
    !path.includes('.')
  );
}

function navigateResponse(request) {
  const isOnline =
    typeof navigator !== 'undefined' && navigator.onLine !== false;
  if (!isOnline) {
    return cached('/').catch(() => fetch(request));
  }
  return fetch(request)
    .then((response) =>
      response.ok ? response : cached('/').catch(() => response)
    )
    .catch(() => cached('/'));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  const flagged =
    path.startsWith('/sql-workers/') ||
    path.startsWith('/assets/sqlite-worker-');
  if (paths.has(path) && (!url.search || flagged)) {
    event.respondWith(cached(path).catch(() => fetch(request)));
    return;
  }
  if (isDocumentNavigate(request, path)) {
    event.respondWith(navigateResponse(request));
  }
});

self.addEventListener('message', (event) => {
  if (event.data === 'apply-game-update') event.waitUntil(self.skipWaiting());
});
