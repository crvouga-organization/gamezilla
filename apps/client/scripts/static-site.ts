// @io-wall-ok filesystem
import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { file } from 'bun';

const DIST_DIR = join(import.meta.dir, '..', 'dist');
const INDEX_HTML = join(DIST_DIR, 'index.html');

export function isolationHeaders(
  pathname: string,
  original?: Headers
): Headers {
  const headers = new Headers(original);
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set(
    'Cross-Origin-Opener-Policy',
    pathname === '/sso-callback' ? 'same-origin-allow-popups' : 'same-origin'
  );
  return headers;
}

function resolveStaticPath(pathname: string): string {
  const safe = pathname.startsWith('/') ? pathname.slice(1) : pathname;
  if (safe.length === 0) return INDEX_HTML;
  return join(DIST_DIR, safe);
}

export function openStaticSite() {
  const indexFile = file(INDEX_HTML);
  assert.ok(
    indexFile.size > 0,
    'dist/index.html must exist — run `bun run --filter @apps/client build` first',
    { path: INDEX_HTML }
  );

  return async (pathname: string): Promise<Response> => {
    const candidate = file(resolveStaticPath(pathname));
    const body = (await candidate.exists()) ? candidate : indexFile;
    return new Response(body, { headers: isolationHeaders(pathname) });
  };
}
