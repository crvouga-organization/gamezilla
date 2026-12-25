import api from '@apps/product-api-ts/server';
import type { ApiWorkerEnv } from '@libs/app-root-shared-ts/env';
import {
  mobileSeller,
  webSeller,
} from '@libs/app-root-shared-ts/reward-sellers';
import type {
  ExecutionContext,
  ExportedHandler,
} from '@libs/app-root-shared-ts/worker-handler';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { type AssetFetcher, serveAsset } from './asset-fallback';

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
      return sellerResponse(path, env);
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
    const result = serveAsset(request, env.ASSETS, (fallbackRequest) =>
      serveRetainedFallback(fallbackRequest, env)
    );
    if (!isAdsenseH5Enabled(env) || !webSeller(env.ADSENSE_CLIENT_ID))
      return result;
    return result.then((response) => {
      const policy = response.headers.get('content-security-policy');
      if (
        !policy ||
        !response.headers.get('content-type')?.startsWith('text/html') ||
        path === '/sso-callback' ||
        /^\/(?:privacy|terms|delete-account)(?:\.html)?\/?$/i.test(path)
      )
        return response;
      const headers = new Headers(response.headers);
      const sources =
        ' https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://www.google.com';
      headers.set(
        'content-security-policy',
        policy.replace(
          /(script|frame|connect|img|media)-src [^;]*/g,
          (directive) => directive + sources
        )
      );
      return new Response(response.body, { status: response.status, headers });
    });
  },
  scheduled: api.scheduled,
} satisfies ExportedHandler<AppWorkerEnv>;

function isAdsenseH5Enabled(env: AppWorkerEnv): boolean {
  if (env.ADSENSE_H5_ENABLED !== undefined) {
    return env.ADSENSE_H5_ENABLED === 'true';
  }
  return env.ADS_ENABLED === 'true';
}

async function serveRetainedFallback(
  request: Request,
  env: AppWorkerEnv
): Promise<Response | null> {
  const [{ retainedAssetStore }, { serveRetainedAsset }] = await Promise.all([
    import('./retained-asset-store'),
    import('./retained-assets'),
  ]);
  const store = await retainedAssetStore(env, createGlobalHttpClient());
  return store === null
    ? null
    : serveRetainedAsset(request, store, wallClock.now());
}

function sellerResponse(path: string, env: AppWorkerEnv) {
  const lines = [
    ...new Set(
      (path === '/ads.txt'
        ? [webSeller(env.ADSENSE_CLIENT_ID)]
        : [
            mobileSeller(env.ADMOB_ANDROID_UNIT),
            mobileSeller(env.ADMOB_IOS_UNIT),
          ]
      ).filter(Boolean)
    ),
  ];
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
