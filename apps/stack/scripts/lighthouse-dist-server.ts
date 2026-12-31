// @io-wall-ok network filesystem
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { wallClock } from '@platform/clock-shared/wall';
import { PUBLIC_ANSWERS_PATH } from '@platform/sync-engine-results-shared/public-answers-path';

const MIME: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
};

const EMPTY_ANSWER_HASH = '0'.repeat(32);

const ROBOTS = 'User-agent: *\nAllow: /\n';

function contentType(path: string): string {
  return MIME[extname(path)] ?? 'application/octet-stream';
}

function acceptsGzip(request: IncomingMessage): boolean {
  return String(request.headers['accept-encoding'] ?? '').includes('gzip');
}

function compressible(type: string): boolean {
  return (
    type.startsWith('text/') ||
    type.includes('javascript') ||
    type.includes('json') ||
    type.includes('xml') ||
    type.includes('wasm')
  );
}

type Reply = {
  readonly status: number;
  readonly body: string | Buffer;
  readonly type: string;
  readonly extra?: Readonly<Record<string, string>>;
};

function send(response: ServerResponse, reply: Reply): void {
  const { status, body, type, extra = {} } = reply;
  response.writeHead(status, {
    'content-type': type,
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-embedder-policy': 'require-corp',
    ...extra,
  });
  response.end(body);
}

function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  file: string
): void {
  const type = contentType(file);
  const body = readFileSync(file);
  const hashed = file.includes(`${sep}assets${sep}`);
  const headers: Record<string, string> = {
    'cache-control': hashed
      ? 'public, max-age=31536000, immutable'
      : 'no-store',
  };
  if (compressible(type) && acceptsGzip(request)) {
    headers['content-encoding'] = 'gzip';
    headers['vary'] = 'accept-encoding';
    send(response, {
      status: 200,
      body: gzipSync(body),
      type,
      extra: headers,
    });
    return;
  }
  send(response, { status: 200, body, type, extra: headers });
}

const JSON_TYPE = 'application/json; charset=utf-8';

function readJsonRecord(raw: string): Record<string, unknown> | null {
  if (raw.length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed))
      : null;
  } catch {
    return null;
  }
}

function readRequestBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () =>
      resolveBody(Buffer.concat(chunks).toString('utf8'))
    );
    request.on('error', () => resolveBody(''));
  });
}

function staticDistRoute(path: string): Reply | null {
  if (path === '/robots.txt') {
    return { status: 200, body: ROBOTS, type: 'text/plain; charset=utf-8' };
  }
  if (path === '/api/health' || path === '/api/health/ready') {
    return {
      status: 200,
      body: '{"status":"ok"}',
      type: JSON_TYPE,
    };
  }
  if (path === PUBLIC_ANSWERS_PATH) {
    return {
      status: 200,
      body: JSON.stringify({ hash: EMPTY_ANSWER_HASH, tables: {} }),
      type: JSON_TYPE,
    };
  }
  if (path === '/api/tts/audio/index.json') {
    return { status: 200, body: '[]', type: JSON_TYPE };
  }
  if (
    path.startsWith('/api/observability/v1/') ||
    path === '/api/observatory-live/heartbeat' ||
    path.startsWith('/api/sync/')
  ) {
    return { status: 200, body: '{}', type: JSON_TYPE };
  }
  if (path === '/api/mutations') {
    return {
      status: 200,
      body: JSON.stringify({
        ok: true,
        serverTimeMs: wallClock.now(),
        ackSeq: 1,
        verdicts: [],
      }),
      type: JSON_TYPE,
    };
  }
  return null;
}

const RESULT_QUERY_DEFAULTS: Readonly<Record<string, unknown>> = {
  onlineSpaceHosts: { spaceIds: [] },
  recommendedSpaces: { spaces: [] },
  recommendedFriends: { recommendations: [] },
  searchPeople: { results: [] },
  billingSummary: { subscription: null, confirmedBy: 'provider' },
  matchRecord: { finished: 0, won: 0, drawn: 0 },
  matchKeptRecord: { finished: 0, won: 0, drawn: 0 },
  matchActivity: { recent: [] },
  matchKeptActivity: { recent: [] },
  matchLeaderboard: { overall: { entries: [], total: 0 }, games: [] },
  headToHead: { countedUntil: null, games: [] },
  'observatory.onlineNow': { entries: [] },
  'observatory.liveSession': { online: false },
};

function replyForQueryItem(item: unknown): Record<string, unknown> {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    return { status: 'not_modified' };
  }
  const entry: Record<string, unknown> = Object.fromEntries(
    Object.entries(item)
  );
  const name = entry['name'];
  const lastHash = entry['lastHash'];
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    (typeof lastHash === 'string' && lastHash.length > 0)
  ) {
    return { status: 'not_modified' };
  }
  if (Object.hasOwn(RESULT_QUERY_DEFAULTS, name)) {
    const period = typeof entry['period'] === 'string' ? entry['period'] : null;
    return {
      status: 'ok',
      checkpoint: '1',
      hash: 'lh-empty',
      result: {
        value: RESULT_QUERY_DEFAULTS[name],
        sources: [],
        sourceAsOf: null,
        period,
      },
    };
  }
  return {
    status: 'ok',
    checkpoint: '1',
    hash: 'lh-empty',
    tables: {},
  };
}

async function dynamicApiRoute(
  path: string,
  request: IncomingMessage
): Promise<Reply | null> {
  if (path === '/api/identity/anon/ensure') {
    const payload = readJsonRecord(await readRequestBody(request));
    const proposed = payload?.['userId'];
    const userId =
      typeof proposed === 'string' && proposed.length > 0
        ? proposed
        : 'lighthouse-anon-user';
    return {
      status: 200,
      body: JSON.stringify({ userId, accountId: userId, isAnon: true }),
      type: JSON_TYPE,
    };
  }
  if (path === '/api/query') {
    const payload = readJsonRecord(await readRequestBody(request));
    const queries = payload?.['queries'];
    const items = Array.isArray(queries) ? queries : [];
    return {
      status: 200,
      body: JSON.stringify({
        responses: items.map((item) => replyForQueryItem(item)),
      }),
      type: JSON_TYPE,
    };
  }
  if (path.startsWith('/api/')) {
    return {
      status: 404,
      body: '{"error":"not_found"}',
      type: JSON_TYPE,
    };
  }
  return null;
}

function isInsideRoot(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${sep}`);
}

function resolveDistTarget(root: string, path: string): string {
  const relative = normalize(decodeURIComponent(path)).replace(
    /^(\.\.(\/|\\|$))+/,
    ''
  );
  const file = join(root, relative === '' ? 'index.html' : relative);
  return isInsideRoot(root, file) && existsSync(file) && statSync(file).isFile()
    ? file
    : join(root, 'index.html');
}

async function serveDistRequest(
  root: string,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const rawUrl = request.url ?? '/';
  const normalizedUrl = rawUrl.startsWith('//')
    ? rawUrl.replace(/^\/+/, '/')
    : rawUrl;
  const path = new URL(normalizedUrl, 'http://127.0.0.1').pathname;
  const route = staticDistRoute(path) ?? (await dynamicApiRoute(path, request));
  if (route !== null) {
    send(response, route);
    return;
  }
  const target = resolveDistTarget(root, path);
  if (!isInsideRoot(root, target) || !existsSync(target)) {
    send(response, {
      status: 404,
      body: 'missing',
      type: 'text/plain; charset=utf-8',
    });
    return;
  }
  sendFile(request, response, target);
}

export function startDistServer(dist: string): Promise<{
  readonly url: string;
  readonly close: () => Promise<void>;
}> {
  const root = resolve(dist);
  const server = createServer((request, response) => {
    void serveDistRequest(root, request, response);
  });
  return new Promise((ready, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('dist server has no port'));
        return;
      }
      ready({
        url: `http://127.0.0.1:${String(address.port)}/`,
        close: () =>
          new Promise((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
          }),
      });
    });
  });
}
