// @io-wall-ok storage

import type { EdgeCache } from '@product/app-root-shared/server-env';

export function workerEdgeCache(): EdgeCache {
  return {
    match: async (url) =>
      typeof caches === 'undefined'
        ? undefined
        : caches.default.match(url).catch(() => undefined),
    put: async (url, response) => {
      if (typeof caches !== 'undefined')
        await caches.default.put(url, response);
    },
  };
}
