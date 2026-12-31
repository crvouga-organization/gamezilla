// @io-wall-ok network
import { join } from 'node:path';
import type { Transfer } from './player-speed';

export function serveBuild(directory: string) {
  const transfers: Transfer[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const path =
        url.pathname === '/' ||
        request.headers.get('sec-fetch-dest') === 'document'
          ? '/index.html'
          : url.pathname;
      const file = Bun.file(join(directory, path));
      if (request.method !== 'GET' || !(await file.exists()))
        return new Response(null, { status: 404 });
      const raw = await file.bytes();
      const compress = /\.(html|js|css|json|svg|wasm)$/.test(path);
      const body = compress ? Bun.gzipSync(raw) : raw;
      transfers.push({ path, bytes: body.byteLength });
      return new Response(body, {
        headers: {
          'content-type': file.type,
          ...(compress ? { 'content-encoding': 'gzip' } : {}),
          'cache-control':
            path.startsWith('/assets/') || path.startsWith('/sql-workers/')
              ? 'public, max-age=86400'
              : 'no-store',
          'cross-origin-opener-policy': 'same-origin',
          'cross-origin-embedder-policy': 'require-corp',
        },
      });
    },
  });
  return { url: server.url.href, transfers, stop: () => server.stop(true) };
}
