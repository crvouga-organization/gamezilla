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

const TEXT_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'x-content-type-options': 'nosniff',
};

const H5_CSP_SOURCES =
  ' https://*.googlesyndication.com https://*.doubleclick.net https://*.googleadservices.com https://www.google.com';

function adsTxtResponse(
  path: '/ads.txt' | '/app-ads.txt',
  env: AppWorkerEnv
): Response {
  const candidates =
    path === '/ads.txt'
      ? [webSeller(env.ADSENSE_CLIENT_ID)]
      : [
          mobileSeller(env.ADMOB_ANDROID_UNIT),
          mobileSeller(env.ADMOB_IOS_UNIT),
        ];
  const lines = [...new Set(candidates.filter(Boolean))];
  return lines.length
    ? new Response(lines.join('\n') + '\n', { headers: TEXT_HEADERS })
    : new Response(null, { status: 404 });
}

function withH5Csp(
  response: Response,
  path: string,
  env: AppWorkerEnv
): Response {
  if (env.ADSENSE_H5_ENABLED !== 'true' || !webSeller(env.ADSENSE_CLIENT_ID))
    return response;
  const policy = response.headers.get('content-security-policy');
  if (
    !policy ||
    !response.headers.get('content-type')?.startsWith('text/html') ||
    path === '/sso-callback'
  )
    return response;
  const headers = new Headers(response.headers);
  headers.set(
    'content-security-policy',
    policy.replace(
      /(script|frame|connect|img|media)-src [^;]*/g,
      (directive) => directive + H5_CSP_SOURCES
    )
  );
  return new Response(response.body, { status: response.status, headers });
}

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
      return Promise.resolve(adsTxtResponse(path, env));
    }
    if (path === '/robots.txt') {
      return Promise.resolve(
        new Response('User-agent: *\nAllow: /\n', { headers: TEXT_HEADERS })
      );
    }
    return serveAsset(request, env.ASSETS, async (assetRequest) => {
      const store = await retainedAssetStore(env, createGlobalHttpClient());
      return store === null ? null : serveRetainedAsset(assetRequest, store);
    }).then((response) => withH5Csp(response, path, env));
  },
  scheduled: api.scheduled,
} satisfies ExportedHandler<AppWorkerEnv>;
