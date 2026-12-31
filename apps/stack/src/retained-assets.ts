import type {
  ObjectStore,
  StoredObject,
} from '@platform/object-store-shared/interface';
import type { EdgeCache } from '@product/app-root-shared/server-env';

const RETAINED_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const RETAINED_MISS_TTL_SECONDS = 5;
const LOOKUP_PREFIX = '/__retained-asset-lookup/';
const MISS_HEADER = 'X-Retained-Asset-Miss';

export type RetainedAssetCache = {
  readonly edge: EdgeCache;
  readonly defer: (task: Promise<void>) => void;
};

const DAY_MS = 86_400_000;
export const ARCHIVE_EPOCH_DAYS = 7;
export const ARCHIVE_EXPIRY_DAYS = 21;
const ARCHIVE_AGES_DAYS = [0, 7, 14, 21] as const;

function epochOf(nowMs: number): number {
  return Math.floor(nowMs / (ARCHIVE_EPOCH_DAYS * DAY_MS));
}

export function archiveKey(key: string, nowMs: number): string {
  return `e${String(epochOf(nowMs))}/${key}`;
}

function archivedCopies(key: string, nowMs: number): readonly string[] {
  const copies = ARCHIVE_AGES_DAYS.map((age) =>
    archiveKey(key, nowMs - age * DAY_MS)
  );
  return [...copies, key];
}

export function retainedAssetKey(pathname: string): string | null {
  if (
    !/^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(
      pathname
    ) ||
    pathname.includes('..')
  )
    return null;
  return pathname.slice('/assets/'.length);
}

export function retainedLookupUrl(request: Request, key: string): string {
  return new URL(LOOKUP_PREFIX + key, request.url).href;
}

type ArchiveReader = Pick<ObjectStore, 'get'> & {
  readonly supported?: Pick<ObjectStore, 'get'>;
};

async function findArchived(
  store: ArchiveReader,
  key: string,
  nowMs: number
): Promise<StoredObject | null> {
  const pinned = await store.supported?.get(key);
  if (pinned) return pinned;
  for (const copy of archivedCopies(key, nowMs)) {
    const asset = await store.get(copy);
    if (asset !== null) return asset;
  }
  return null;
}

function remember(
  cache: RetainedAssetCache | undefined,
  url: string,
  response: Response
): void {
  if (cache === undefined) return;
  cache.defer(cache.edge.put(url, response).catch(() => undefined));
}

function missMarker(nowMs: number): Response {
  return new Response(null, {
    headers: {
      'Cache-Control': `public, max-age=${String(RETAINED_MISS_TTL_SECONDS)}`,
      [MISS_HEADER]: String(nowMs + RETAINED_MISS_TTL_SECONDS * 1000),
    },
  });
}

async function cachedAnswer(
  request: Request,
  cached: Response
): Promise<Response | null> {
  if (cached.headers.get(MISS_HEADER) !== null) {
    await cached.body?.cancel();
    return null;
  }
  if (request.method !== 'HEAD') return cached;
  await cached.body?.cancel();
  return new Response(null, { headers: cached.headers });
}

function assetResponse(asset: StoredObject, body: BodyInit | null): Response {
  return new Response(body, {
    headers: {
      'Content-Type': asset.contentType,
      'Content-Length': String(asset.size),
      'Cache-Control': RETAINED_ASSET_CACHE_CONTROL,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function serveRetainedAsset(
  request: Request,
  store: ArchiveReader,
  nowMs: number,
  cache?: RetainedAssetCache
): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const key = retainedAssetKey(new URL(request.url).pathname);
  if (key === null) return null;
  const url = retainedLookupUrl(request, key);
  const cached = await cache?.edge.match(url);
  if (cached !== undefined) {
    const expires = cached.headers.get(MISS_HEADER);
    if (expires === null || Number(expires) > nowMs)
      return cachedAnswer(request, cached);
    await cached.body?.cancel();
  }
  const asset = await findArchived(store, key, nowMs);
  if (asset === null) {
    remember(cache, url, missMarker(nowMs));
    return null;
  }
  if (request.method === 'HEAD') {
    await asset.body.cancel();
    return assetResponse(asset, null);
  }
  const response = assetResponse(asset, asset.body);
  remember(cache, url, response.clone());
  return response;
}
