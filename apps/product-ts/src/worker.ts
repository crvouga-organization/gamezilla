import api from '@apps/product-api-ts/server';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import { rewardSellers } from '@libs/app-root-shared-ts/reward-sellers';
import type {
  ExecutionContext,
  ExportedHandler,
} from '@libs/app-root-shared-ts/worker-handler';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { type AssetFetcher, serveAsset } from './asset-fallback';
import { retainedAssetStore } from './retained-asset-store';
import { serveRetainedAsset } from './retained-assets';

export { PubSubHub } from '@apps/product-api-ts/pubsub-hub';
export { RoomServer } from '@apps/product-api-ts/room';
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
    if (path === '/ads.txt' || path === '/app-ads.txt') {
      const publisher = env.ADSENSE_CLIENT_ID;
      const lines = rewardSellers(env.APPLIXIR_ADS_TXT);
      if (path === '/ads.txt' && publisher && /^ca-pub-\d{16}$/.test(publisher))
        lines.unshift(
          `google.com, ${publisher.slice(3)}, DIRECT, f08c47fec0942fa0`
        );
      return Promise.resolve(
        lines.length
          ? new Response(lines.join('\n') + '\n', {
              headers: {
                'content-type': 'text/plain; charset=utf-8',
                'x-content-type-options': 'nosniff',
              },
            })
          : new Response(null, { status: 404 })
      );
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
    return serveAsset(request, env.ASSETS, async (request) => {
      const store = await retainedAssetStore(env, createGlobalHttpClient());
      return store === null ? null : serveRetainedAsset(request, store);
    });
  },
  scheduled: api.scheduled,
} satisfies ExportedHandler<AppWorkerEnv>;
