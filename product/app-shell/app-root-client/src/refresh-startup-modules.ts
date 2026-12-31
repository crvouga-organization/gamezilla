// @io-wall-ok network

import type { Timers } from '@platform/clock-shared/types';

export const MODULE_REFRESH_TIMEOUT_MS = 5_000;

type StartupPage = Pick<Document, 'URL' | 'baseURI' | 'querySelectorAll'>;

export type StartupModuleRefresh = {
  readonly document: StartupPage;
  readonly timers: Timers;
  readonly fetch: (
    url: string,
    init: { readonly cache: 'reload'; readonly signal: AbortSignal }
  ) => Promise<Response | void>;
};

const STARTUP_MODULE_SELECTOR =
  'link[rel="modulepreload"][href], link[rel="stylesheet"][href], script[type="module"][src]';

function resolveModuleUrl(reference: string, page: StartupPage): URL | null {
  try {
    return new URL(reference, page.baseURI);
  } catch {
    return null;
  }
}

export function startupModuleUrls(document: StartupPage): readonly string[] {
  const page = new URL(document.URL);
  const urls = new Set<string>();
  for (const node of document.querySelectorAll(STARTUP_MODULE_SELECTOR)) {
    const reference = node.getAttribute('href') ?? node.getAttribute('src');
    if (!reference?.trim()) continue;
    const url = resolveModuleUrl(reference, document);
    if (!url || url.protocol !== page.protocol || url.host !== page.host)
      continue;
    if (url.username || url.password) continue;
    url.hash = '';
    urls.add(url.href);
  }
  return [...urls];
}

export async function refreshStartupModules(
  refresh: StartupModuleRefresh
): Promise<void> {
  const urls = startupModuleUrls(refresh.document);
  if (!urls.length) return;
  const abort = new AbortController();
  const timeout = Promise.withResolvers<void>();
  const deadline = refresh.timers.setTimeout(() => {
    timeout.resolve();
    abort.abort();
  }, MODULE_REFRESH_TIMEOUT_MS);
  try {
    const requests = urls.map(async (url) => {
      const response = await refresh.fetch(url, {
        cache: 'reload',
        signal: abort.signal,
      });
      await response?.body?.pipeTo(new WritableStream(), {
        signal: abort.signal,
      });
    });
    await Promise.race([Promise.allSettled(requests), timeout.promise]);
  } finally {
    refresh.timers.clearTimeout(deadline);
  }
}

export function refreshStartupModulesFromOrigin(
  document: Document,
  timers: Timers
): Promise<void> {
  return refreshStartupModules({
    document,
    timers,
    fetch: (url, init) => globalThis.fetch(url, init),
  });
}
