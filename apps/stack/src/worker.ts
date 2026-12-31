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

import { RoomServer as AppRoom } from '@apps/api/room';

async function refreshGameSelection(env: ApiWorkerEnv) {
  if (!env.S3_BUCKET) return;
  const recovery = await import('./game-recovery');
  await recovery.refreshGameSelection(env);
}

export class RoomServer extends AppRoom {
  private readonly worker: ApiWorkerEnv;
  constructor(...args: ConstructorParameters<typeof AppRoom>) {
    super(...args);
    this.worker = args[1];
  }
  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer
  ) {
    await refreshGameSelection(this.worker);
    return super.webSocketMessage?.(ws, message);
  }
  override async fetch(request: Request) {
    if (request.method === 'POST') await refreshGameSelection(this.worker);
    return super.fetch(request);
  }
}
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
    if (path === '/artifact-provenance.json') {
      const response = await env.ASSETS.fetch(request);
      if (
        !env.BUILD_SHA &&
        response.headers.get('Cache-Control') === 'no-store'
      )
        return response;
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'no-store');
      if (env.BUILD_SHA) headers.set('X-Deployment-Sha', env.BUILD_SHA);
      return new Response(response.body, { status: response.status, headers });
    }
    if (
      request.method === 'POST' &&
      /^\/api\/mobile-update\/\d+\.\d+\.\d+(?:-[a-f0-9]{64})?$/.test(path)
    ) {
      const descriptor = path.slice(5) + '.json';
      const url = new URL('/' + descriptor, request.url);
      const update = await mobileUpdate(descriptor, env);
      if (!update) return env.ASSETS.fetch(new Request(url));
      if (!update.ok) return update;
      return nativeDescriptor(
        update,
        path.slice('/api/mobile-update/'.length),
        url.origin
      );
    }
    if (path === '/api/game-artifacts') {
      const { gameSelectionResponse } = await import('./game-recovery');
      return gameSelectionResponse(request, env);
    }
    if (request.method === 'POST' && path.endsWith('/mutations'))
      await refreshGameSelection(env);
    if (path === '/api' || path.startsWith('/api/')) {
      return api.fetch(request, env, ctx);
    }
    if (path.startsWith('/answers/') || path.startsWith('/voice/')) {
      const [{ publicContent }, { retainedAssetStore }, { workerEdgeCache }] =
        await Promise.all([
          import('./public-content'),
          import('./retained-asset-store'),
          import('@apps/api/worker-edge-cache'),
        ]);
      return publicContent(
        request,
        () =>
          retainedAssetStore(
            env,
            createGlobalHttpClient(),
            1,
            'public-content'
          ),
        { edge: workerEdgeCache(), defer: (task) => ctx.waitUntil(task) }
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
    return serveAsset(request, env.ASSETS, (fallbackRequest) =>
      serveRetainedFallback(fallbackRequest, env, ctx)
    );
  },
  async scheduled(controller, env, ctx) {
    await refreshGameSelection(env);
    return api.scheduled(controller, env, ctx);
  },
} satisfies ExportedHandler<AppWorkerEnv>;

async function serveRetainedFallback(
  request: Request,
  env: AppWorkerEnv,
  ctx: ExecutionContext
): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (/^\/assets\/mobile-[a-f0-9]{64}\.zip$/.test(path)) {
    const archive = await mobileUpdate(
      path.slice(1),
      env,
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

async function mobileUpdate(
  key: string,
  env: ApiWorkerEnv,
  head = false
): Promise<Response | null> {
  try {
    const { retainedAssetStore } = await import('./retained-asset-store');
    const store = await retainedAssetStore(
      env,
      createGlobalHttpClient(),
      1,
      'mobile-updates'
    );
    const object = await store?.get(key);
    if (!object) return null;
    if (head) await object.body.cancel();
    return new Response(head ? null : object.body, {
      headers: {
        'Content-Type': object.contentType,
        'Content-Length': String(object.size),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': key.endsWith('.zip')
          ? 'public, max-age=31536000, immutable'
          : 'no-store',
      },
    });
  } catch {
    return unavailableUpdate();
  }
}

function unavailableUpdate(): Response {
  return new Response('Update temporarily unavailable', {
    status: 503,
    headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' },
  });
}

async function nativeDescriptor(
  response: Response,
  native: string,
  origin: string
): Promise<Response> {
  try {
    const bytes = await response.bytes();
    const descriptor: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      !descriptor ||
      typeof descriptor !== 'object' ||
      !('version' in descriptor) ||
      typeof descriptor.version !== 'string' ||
      !descriptor.version.startsWith(native + '+')
    )
      return unavailableUpdate();
    if (!matchesArchive(descriptor, origin)) return unavailableUpdate();
    return new Response(bytes, { headers: response.headers });
  } catch {
    return unavailableUpdate();
  }
}

function matchesArchive(descriptor: object, origin: string): boolean {
  return (
    'checksum' in descriptor &&
    typeof descriptor.checksum === 'string' &&
    /^[a-f0-9]{64}$/.test(descriptor.checksum) &&
    'url' in descriptor &&
    descriptor.url === origin + '/assets/mobile-' + descriptor.checksum + '.zip'
  );
}
