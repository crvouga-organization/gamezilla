// @io-wall-ok network filesystem timers
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const MIME: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function contentType(file: string): string {
  return MIME[extname(file)] ?? 'application/octet-stream';
}

function isCompressible(type: string): boolean {
  return (
    type.startsWith('text/') ||
    type.includes('javascript') ||
    type.includes('json') ||
    type.includes('xml') ||
    type.includes('wasm')
  );
}

type CachedFile = {
  readonly raw: Buffer;
  readonly gzip: Buffer | null;
  readonly type: string;
  readonly hashed: boolean;
};

function readCached(
  cache: Map<string, CachedFile>,
  file: string
): CachedFile {
  const existing = cache.get(file);
  if (existing !== undefined) return existing;
  const raw = readFileSync(file);
  const type = contentType(file);
  const entry: CachedFile = {
    raw,
    gzip: isCompressible(type) ? gzipSync(raw) : null,
    type,
    hashed: file.includes(`${sep}assets${sep}`),
  };
  cache.set(file, entry);
  return entry;
}

function sendStatic(
  request: IncomingMessage,
  response: ServerResponse,
  entry: CachedFile
): void {
  const acceptsGzip = String(request.headers['accept-encoding'] ?? '').includes(
    'gzip'
  );
  const useGzip = acceptsGzip && entry.gzip !== null;
  const headers: Record<string, string> = {
    'content-type': entry.type,
    'cache-control': entry.hashed
      ? 'public, max-age=31536000, immutable'
      : 'no-store',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-embedder-policy': 'require-corp',
    ...(useGzip ? { 'content-encoding': 'gzip', vary: 'accept-encoding' } : {}),
  };
  response.writeHead(200, headers);
  response.end(useGzip ? entry.gzip : entry.raw);
}

function resolveStaticTarget(root: string, pathname: string): string | null {
  const relative = normalize(decodeURIComponent(pathname)).replace(
    /^(\.\.(\/|\\|$))+/,
    ''
  );
  const candidate = join(root, relative === '' ? 'index.html' : relative);
  const inside = (path: string): boolean =>
    path === root || path.startsWith(`${root}${sep}`);
  const target =
    inside(candidate) && existsSync(candidate) && statSync(candidate).isFile()
      ? candidate
      : join(root, 'index.html');
  return inside(target) && existsSync(target) ? target : null;
}

export type PerfDistServer = {
  readonly url: string;
  readonly close: () => Promise<void>;
};

export function startPerfDistServer(
  distDir: string,
  options: { readonly assetDelayMs?: number } = {}
): Promise<PerfDistServer> {
  const root = resolve(distDir);
  const cache = new Map<string, CachedFile>();
  const delayMs = options.assetDelayMs ?? 0;

  const handle = (
    request: IncomingMessage,
    response: ServerResponse
  ): void => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (pathname.startsWith('/api/') || pathname.startsWith('/ws')) {
      response.writeHead(503, {
        'content-type': 'application/json',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'require-corp',
      });
      response.end('{"error":"offline-perf-harness"}');
      return;
    }
    const target = resolveStaticTarget(root, pathname);
    if (target === null) {
      response.writeHead(404).end('not found');
      return;
    }
    const entry = readCached(cache, target);
    if (delayMs > 0 && entry.hashed) {
      setTimeout(() => sendStatic(request, response, entry), delayMs);
      return;
    }
    sendStatic(request, response, entry);
  };

  const server = createServer(handle);
  return new Promise((ready, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('perf dist server has no port'));
        return;
      }
      ready({
        url: `http://127.0.0.1:${String(address.port)}`,
        close: () =>
          new Promise((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
          }),
      });
    });
  });
}
