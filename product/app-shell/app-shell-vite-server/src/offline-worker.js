// @io-wall-ok network storage platform timers coordination
const prefix = 'offline-play-';
const name = prefix + release.version;
const paths = new Set(release.paths);
const ledgerName = 'offline-running';
const opened = { release: name };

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
    cache:
      path.startsWith('/assets/') || path.startsWith('/sql-workers/programs/')
        ? 'default'
        : 'reload',
    priority: 'low',
  });
}

const INSTALL_CONCURRENCY = 4;
const ASSET_FETCH_ATTEMPTS = 3;
const ASSET_RETRY_BASE_MS = 250;
const ASSET_RETRY_MAX_MS = 2_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(attempt, response) {
  const header = response?.headers?.get('Retry-After');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1_000, ASSET_RETRY_MAX_MS);
    }
  }
  return Math.min(ASSET_RETRY_BASE_MS * 3 ** attempt, ASSET_RETRY_MAX_MS);
}

function checkScript(path, response) {
  if (!path.endsWith('.js') || !response.ok) return;
  const type = response.headers.get('Content-Type') ?? '';
  if (!/^(?:text|application)\/(?:java|ecma)script\s*(?:;|$)/i.test(type)) {
    throw new TypeError('Expected a JavaScript module');
  }
}

async function readCompleteModule(path, response) {
  if (response.ok && path.endsWith('.js')) await response.clone().arrayBuffer();
}

async function fetchAssetWithRetry(request, path, onDemand = false) {
  let lastError;
  let lastResponse;
  for (let attempt = 0; attempt < ASSET_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(
        attempt === 0 ? request : new Request(request, { cache: 'reload' })
      );
      checkScript(path, response);
      if (onDemand) await readCompleteModule(path, response);
      if (response.status < 500 || attempt === ASSET_FETCH_ATTEMPTS - 1) {
        return response;
      }
      lastResponse = response;
      await sleep(retryDelayMs(attempt, response));
    } catch (error) {
      lastError = error;
      if (attempt === ASSET_FETCH_ATTEMPTS - 1) break;
      await sleep(retryDelayMs(attempt));
    }
  }
  if (lastResponse) return lastResponse;
  throw lastError ?? new Error('Asset download failed');
}

async function runningReleaseCopy(path) {
  if (!path.startsWith('/assets/')) return undefined;
  for (const key of await caches.keys()) {
    if (!key.startsWith(prefix) || key === name) continue;
    const copy = await caches.match(path, { cacheName: key, ignoreVary: true });
    if (copy) return copy;
  }
  return undefined;
}

async function cacheAsset(cache, path) {
  const copy = await runningReleaseCopy(path);
  if (copy) return cache.put(path, copy);
  const response = await fetchAssetWithRetry(assetRequest(path), path, true);
  if (!response.ok) throw new Error('Unavailable offline asset');
  await cache.put(path, response);
}

function chunksOf(html) {
  const names = /<script type="importmap"[^>]*>([^<]*)<\/script>/.exec(html);
  return names ? Object.values(JSON.parse(names[1]).imports) : [];
}

function isPageOfRelease(html) {
  return (
    html.includes(release.entry) &&
    chunksOf(html).every((path) => paths.has(path))
  );
}

async function downloadBounded(cache, files, onFailure) {
  const queue = files.values();
  async function download() {
    for (const path of queue) {
      try {
        await cacheAsset(cache, path);
      } catch (error) {
        onFailure(path, error);
      }
    }
  }
  await Promise.all(Array.from({ length: INSTALL_CONCURRENCY }, download));
}

async function cacheCore(cache, files) {
  let failure;
  await downloadBounded(cache, files, (_path, error) => {
    failure ??= error;
  });
  if (failure) throw failure;
}

async function cacheDeferred(cache, files) {
  let incomplete = false;
  await downloadBounded(cache, files, (path) => {
    if (path.endsWith('.js') || path.endsWith('.wasm')) incomplete = true;
  });
  if (incomplete) throw new Error('Incomplete offline games');
}

async function releaseNamed(role) {
  const ledger = await caches.open(ledgerName);
  return (await ledger.match(role))?.text();
}

async function nameRelease(role) {
  const ledger = await caches.open(ledgerName);
  await ledger.put(role, new Response(name));
}

async function prepare() {
  const page = await fetch('/', { cache: 'no-store', credentials: 'omit' });
  if (!page.ok || !isPageOfRelease(await page.clone().text())) {
    throw new Error('Release changed during download');
  }
  const cache = await caches.open(name);
  const corePaths = [];
  const deferredPaths = [];
  for (const path of release.paths) {
    if (path.startsWith('/assets/language-catalogue-')) continue;
    if (isCorePath(path)) corePaths.push(path);
    else deferredPaths.push(path);
  }
  try {
    await cacheCore(cache, corePaths);
    await cacheDeferred(cache, deferredPaths);
    await cache.put('/', page);
    await nameRelease('/waiting').catch(() => undefined);
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
}

self.addEventListener('install', (event) => event.waitUntil(prepare()));

async function replaceRunningRelease() {
  const before = await releaseNamed('/running');
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== name && key !== before)
      await caches.delete(key);
  }
  await nameRelease('/running');
}

self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await replaceRunningRelease().catch(() => undefined);
      await self.clients.claim();
    })()
  )
);

async function cached(path) {
  const response =
    (await caches.match(path, {
      cacheName: opened.release,
      ignoreVary: true,
    })) ?? (await caches.match(path, { cacheName: name, ignoreVary: true }));
  if (!response) throw new Error('Offline file unavailable');
  checkScript(path, response);
  return response;
}

function isDocumentNavigate(request, path) {
  return (
    request.mode === 'navigate' &&
    request.destination === 'document' &&
    !/^\/(api|sso-callback|privacy|terms|delete-account|assets|sql-workers|\.well-known)(\/|$)/.test(
      path
    ) &&
    !path.includes('.')
  );
}

async function isAnyonePlaying() {
  const { held } = await self.navigator.locks.query();
  return held.some((lock) => lock.name.startsWith('live-update-playing:'));
}

async function startWaitingRelease() {
  const { waiting } = self.registration;
  if (waiting?.state !== 'installed') return undefined;
  const next = await releaseNamed('/waiting');
  if (!next || next === name || (await isAnyonePlaying())) return undefined;
  const page = await caches.match('/', { cacheName: next, ignoreVary: true });
  if (!page) return undefined;
  opened.release = next;
  waiting.postMessage('apply-game-update');
  return page;
}

async function openApp(request, path) {
  const next = await startWaitingRelease().catch(() => undefined);
  return next ?? navigateResponse(request, path);
}

function navigateResponse(request, path) {
  const launch = path === '/' || path === '/more' || path.startsWith('/space/');
  const isOnline =
    typeof navigator !== 'undefined' && navigator.onLine !== false;
  if (
    !isOnline ||
    (launch && request.cache !== 'reload' && request.cache !== 'no-cache')
  ) {
    return cached('/').catch(() => fetch(request));
  }
  return fetch(request)
    .then((response) =>
      response.ok ? response : cached('/').catch(() => response)
    )
    .catch(() => cached('/'));
}

async function storeAssetInCache(path, response) {
  const cache = await caches.open(name);
  await cache.put(path, response);
}

async function cachedOrFetchAsset(path, event) {
  try {
    return await cached(path);
  } catch {
    const copy = await runningReleaseCopy(path).catch(() => undefined);
    if (copy) return copy;
    const response = await fetchAssetWithRetry(event.request, path, true);
    if (response.ok && path.startsWith('/assets/')) {
      event.waitUntil(
        storeAssetInCache(path, response.clone()).catch(() => undefined)
      );
    }
    return response;
  }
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
  if (
    (paths.has(path) || path.startsWith('/assets/')) &&
    (!url.search || flagged)
  ) {
    event.respondWith(cachedOrFetchAsset(path, event));
    return;
  }
  if (isDocumentNavigate(request, path)) {
    event.respondWith(openApp(request, path));
  }
});

self.addEventListener('message', (event) => {
  if (event.data === 'apply-game-update') event.waitUntil(self.skipWaiting());
});

function appWindows() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
}

async function showPush(push) {
  const inFront = (await appWindows()).some((client) => client.focused);
  if (inFront && !push.always) return;
  await self.registration.showNotification(push.title, {
    body: push.body,
    tag: push.id,
    renotify: true,
    icon: '/pwa/manifest-icon-192.maskable.png',
    data: { path: push.path },
  });
}

async function openFromPush(path) {
  const [client] = await appWindows();
  if (client === undefined) {
    await self.clients.openWindow(path);
    return;
  }
  client.postMessage({ kind: 'push-opened', path });
  await client.focus();
}

self.addEventListener('push', (event) =>
  event.waitUntil(showPush(event.data.json()))
);

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openFromPush(event.notification.data.path));
});
