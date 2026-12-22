import type {
  ObjectStore,
  StoredObject,
} from '@pkgs/object-store-root-shared-ts/interface';

export const RETAINED_ASSET_CACHE_CONTROL =
  'public, max-age=31536000, immutable';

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

export async function serveRetainedAsset(
  request: Request,
  store: Pick<ObjectStore, 'get'>,
  nowMs: number
): Promise<Response | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const key = retainedAssetKey(new URL(request.url).pathname);
  if (key === null) return null;
  let asset: StoredObject | null = null;
  for (const copy of archivedCopies(key, nowMs)) {
    asset = await store.get(copy);
    if (asset !== null) break;
  }
  if (asset === null) return null;
  if (request.method === 'HEAD') await asset.body.cancel();
  return new Response(request.method === 'HEAD' ? null : asset.body, {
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
