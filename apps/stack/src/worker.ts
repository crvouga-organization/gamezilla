import api from '@apps/api/server';
import { wallClock } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import type {
  ExecutionContext,
  ExportedHandler,
} from '@product/app-root-shared/worker-handler';
import { type AssetFetcher, serveAsset } from './asset-fallback';

export { PubSubHub } from '@apps/api/pubsub-hub';
export { RoomServer } from '@apps/api/room';
export { RoomStorageArchive } from './room-storage-archive';

export type AppWorkerEnv = ApiWorkerEnv & {
  readonly ASSETS: AssetFetcher;
};

export default {
  fetch(
    request: Request,
    env: AppWorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (
      request.method === 'POST' &&
      /^\/api\/mobile-update\/\d+\.\d+\.\d+$/.test(path)
    ) {
      return env.ASSETS.fetch(
        new Request(new URL(path.slice(4) + '.json', request.url))
      );
    }
    if (path === '/api' || path.startsWith('/api/')) {
      return api.fetch(request, env, ctx);
    }
    if (path === '/robots.txt') {
      return Promise.resolve(
        new Response('User-agent: *\nAllow: /\n', {
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'x-content-type-options': 'nosniff',
          },
        })
      );
    }
    return serveAsset(request, env.ASSETS, (fallbackRequest) =>
      serveRetainedFallback(fallbackRequest, env, ctx)
    );
  },
  scheduled: api.scheduled,
} satisfies ExportedHandler<AppWorkerEnv>;

async function serveRetainedFallback(
  request: Request,
  env: AppWorkerEnv,
  ctx: ExecutionContext
): Promise<Response | null> {
  const [{ retainedAssetStore }, { serveRetainedAsset }, { workerEdgeCache }] =
    await Promise.all([
      import('./retained-asset-store'),
      import('./retained-assets'),
      import('@apps/api/worker-edge-cache'),
    ]);
  const store = await retainedAssetStore(env, createGlobalHttpClient());
  return store === null
    ? null
    : serveRetainedAsset(request, store, wallClock.now(), {
        edge: workerEdgeCache(),
        defer: (task) => ctx.waitUntil(task),
      });
}
