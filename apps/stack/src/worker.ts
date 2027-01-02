import api from '@apps/api/server';
import { wallClock } from '@platform/clock-shared/wall';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import type {
  ExecutionContext,
  ExportedHandler,
} from '@product/app-root-shared/worker-handler';
import { type AssetFetcher, serveAsset } from './asset-fallback';

export { RoomServer } from '@apps/api/room';
export { PubSubHub } from '@apps/api/server';
export { RoomStorageArchive } from './room-storage-archive';

export type AppWorkerEnv = ApiWorkerEnv & {
  readonly ASSETS: AssetFetcher;
};

export default {
  async fetch(
    request: Request,
    env: AppWorkerEnv,
    ctx: ExecutionContext
  ): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (
      request.method === 'POST' &&
      /^\/api\/mobile-update\/\d+\.\d+\.\d+(?:-[a-f0-9]{64})?$/.test(path)
    ) {
      return serveMobileDescriptor(path, request, env);
    }
    if (path === '/api' || path.startsWith('/api/')) {
      return api.fetch(request, env, ctx);
    }
    if (path.startsWith('/reports/live-journeys/')) {
      return serveLiveJourneyReportRequest(request, env);
    }
    if (path.startsWith('/answers/') || path.startsWith('/voice/')) {
      return servePublicContentRequest(request, env, ctx);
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

async function serveLiveJourneyReportRequest(
  request: Request,
  env: AppWorkerEnv
): Promise<Response> {
  const [{ serveLiveJourneyReport }, { retainedAssetStore }] =
    await Promise.all([
      import('./live-journey-report-route'),
      import('./retained-asset-store'),
    ]);
  return serveLiveJourneyReport(request, () =>
    retainedAssetStore(env, createGlobalHttpClient(), 1, 'live-journey-reports')
  );
}

async function servePublicContentRequest(
  request: Request,
  env: AppWorkerEnv,
  ctx: ExecutionContext
): Promise<Response> {
  const [{ publicContent }, { retainedAssetStore }, { workerEdgeCache }] =
    await Promise.all([
      import('./public-content'),
      import('./retained-asset-store'),
      import('@apps/api/worker-edge-cache'),
    ]);
  return publicContent(
    request,
    () =>
      retainedAssetStore(env, createGlobalHttpClient(), 1, 'public-content'),
    { edge: workerEdgeCache(), defer: (task) => ctx.waitUntil(task) }
  );
}

async function serveRetainedFallback(
  request: Request,
  env: AppWorkerEnv,
  ctx: ExecutionContext
): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (/^\/assets\/mobile-[a-f0-9]{64}\.zip$/.test(path)) {
    const { mobileUpdate } = await import('./mobile-updates');
    const archive = await mobileUpdate(
      path.slice(1),
      env,
      createGlobalHttpClient(),
      request.method === 'HEAD'
    );
    if (archive) return archive;
  }
  const [{ retainedAssetStore }, { serveRetainedAsset }, { workerEdgeCache }] =
    await Promise.all([
      import('./retained-asset-store'),
      import('./retained-assets'),
      import('@apps/api/worker-edge-cache'),
    ]);
  const http = createGlobalHttpClient();
  const [store, supported] = await Promise.all([
    retainedAssetStore(env, http),
    retainedAssetStore(env, http, 1, 'supported-assets'),
  ]);
  return store === null || supported === null
    ? null
    : serveRetainedAsset(
        request,
        { get: (key) => store.get(key), supported },
        wallClock.now(),
        {
          edge: workerEdgeCache(),
          defer: (task) => ctx.waitUntil(task),
        }
      );
}

async function serveMobileDescriptor(
  path: string,
  request: Request,
  env: AppWorkerEnv
): Promise<Response> {
  const descriptor = path.slice(5) + '.json';
  const url = new URL('/' + descriptor, request.url);
  const { mobileUpdate, nativeDescriptor } = await import('./mobile-updates');
  const update = await mobileUpdate(descriptor, env, createGlobalHttpClient());
  if (!update) return env.ASSETS.fetch(new Request(url));
  if (!update.ok) return update;
  return nativeDescriptor(
    update,
    path.slice('/api/mobile-update/'.length),
    url.origin
  );
}
