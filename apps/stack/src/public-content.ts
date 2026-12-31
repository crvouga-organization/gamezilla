import type { ObjectStore } from '@platform/object-store-shared/interface';
import { isAnswerHash } from '@platform/sync-engine-results-shared/released-answer-files';
import { isRecordingFile } from '@platform/tts-shared/recording-files';
import type { RetainedAssetCache } from './retained-assets';

function contentType(path: string) {
  if (path === '/voice/index.json' || path === '/answers/index.json')
    return 'application/json';
  if (path.startsWith('/voice/') && isRecordingFile(path.slice(7)))
    return 'audio/mpeg';
  if (
    path.startsWith('/answers/') &&
    path.endsWith('.json') &&
    isAnswerHash(path.slice(9, -5))
  )
    return 'application/json';
  return null;
}

export async function publicContent(
  request: Request,
  open: () => Promise<Pick<ObjectStore, 'get'> | null>,
  cache?: RetainedAssetCache
): Promise<Response> {
  const { pathname, origin } = new URL(request.url);
  const type = contentType(pathname);
  if (!type) return new Response(null, { status: 404 });
  if (!['HEAD', 'GET'].includes(request.method))
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  try {
    const url = origin + pathname;
    const cached = await lookup(cache, url, request.method);
    if (cached) return cached;
    const store = await open();
    if (!store) throw new Error('Missing public content store');
    const blob = await store.get(pathname.slice(1));
    if (!blob)
      return new Response(null, {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
    const head = request.method === 'HEAD';
    if (head) await blob.body.cancel();
    const result = new Response(head ? null : blob.body, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'X-Content-Type-Options': 'nosniff',
        'Content-Type': type,
        'Content-Length': String(blob.size),
        'Cache-Control': cachePolicy(pathname),
      },
    });
    if (!head) save(cache, url, result);
    return result;
  } catch {
    return new Response(null, {
      status: 503,
      headers: { 'Retry-After': '5', 'Cache-Control': 'no-store' },
    });
  }
}

async function lookup(
  cache: RetainedAssetCache | undefined,
  url: string,
  method: string
) {
  const cached = await cache?.edge.match(url).catch(() => undefined);
  if (!cached || method === 'GET') return cached;
  await cached.body?.cancel();
  return new Response(null, { headers: cached.headers });
}

function save(
  cache: RetainedAssetCache | undefined,
  url: string,
  response: Response
) {
  cache?.defer(cache.edge.put(url, response.clone()).catch(() => undefined));
}

function cachePolicy(pathname: string) {
  return pathname.endsWith('/index.json')
    ? 'public, max-age=60'
    : 'public, max-age=31536000, immutable';
}
