import { assert } from '@platform/assert-shared/singleton';
import type {
  ObjectStore,
  StoredObject,
} from '@platform/object-store-shared/interface';

const REPORT_PATH_PATTERN =
  /^\/reports\/live-journeys\/([a-z0-9][a-z0-9-]{7,63})\/([a-z0-9][a-z0-9._-]{0,127}\.(html|mp4|gif|json))$/;

const MAX_REPORT_ASSET_BYTES = 64 * 1024 * 1024;

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  mp4: 'video/mp4',
  gif: 'image/gif',
  json: 'application/json; charset=utf-8',
};

const REPORT_HTML_CSP =
  "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

type ParsedByteRange =
  | { readonly kind: 'valid'; readonly start: number; readonly end: number }
  | { readonly kind: 'unsatisfiable' };

type ResolvedReportTarget = {
  readonly key: string;
  readonly extension: string;
  readonly contentType: string;
};

function suffixByteRange(endRaw: string, totalSize: number): ParsedByteRange {
  const suffix = Number(endRaw);
  if (!Number.isSafeInteger(suffix) || suffix <= 0) {
    return { kind: 'unsatisfiable' };
  }
  return {
    kind: 'valid',
    start: Math.max(0, totalSize - suffix),
    end: totalSize - 1,
  };
}

function explicitByteRange(
  startRaw: string,
  endRaw: string,
  totalSize: number
): ParsedByteRange {
  const start = Number(startRaw);
  const end =
    endRaw === '' ? totalSize - 1 : Math.min(totalSize - 1, Number(endRaw));
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return { kind: 'unsatisfiable' };
  }
  return { kind: 'valid', start, end };
}

function parseByteRange(header: string, totalSize: number): ParsedByteRange {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null || totalSize <= 0) return { kind: 'unsatisfiable' };
  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (startRaw === '' && endRaw === '') return { kind: 'unsatisfiable' };
  return startRaw === ''
    ? suffixByteRange(endRaw, totalSize)
    : explicitByteRange(startRaw, endRaw, totalSize);
}

async function readStreamBytes(
  stream: ReadableStream<Uint8Array>,
  expectedSize: number
): Promise<Uint8Array> {
  assert.inRange(
    expectedSize,
    0,
    MAX_REPORT_ASSET_BYTES,
    'live journey report asset size exceeds maximum allowed bytes'
  );
  const buffer = await new Response(stream).arrayBuffer();
  assert.inRange(
    buffer.byteLength,
    0,
    MAX_REPORT_ASSET_BYTES,
    'live journey report stream length exceeds maximum allowed bytes'
  );
  const out = new Uint8Array(buffer.byteLength);
  out.set(new Uint8Array(buffer));
  return out;
}

function baseHeaders(extension: string, contentType: string): Headers {
  const headers = new Headers({
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=604800, immutable',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Referrer-Policy': 'no-referrer',
    'Accept-Ranges': 'bytes',
  });
  if (extension === 'html') {
    headers.set('Content-Security-Policy', REPORT_HTML_CSP);
  }
  return headers;
}

function notFoundResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

function resolveReportTarget(pathname: string): ResolvedReportTarget | null {
  const match = REPORT_PATH_PATTERN.exec(pathname);
  if (match === null) return null;
  const runToken = match[1] ?? '';
  const fileName = match[2] ?? '';
  const extension = match[3] ?? '';
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) return null;
  return { key: `${runToken}/${fileName}`, extension, contentType };
}

async function respondWithRange(
  rangeHeader: string,
  blob: StoredObject,
  headers: Headers
): Promise<Response> {
  const parsed = parseByteRange(rangeHeader, blob.size);
  if (parsed.kind === 'unsatisfiable') {
    await blob.body.cancel();
    headers.set('Content-Range', `bytes */${String(blob.size)}`);
    return new Response(null, { status: 416, headers });
  }
  const bytes = await readStreamBytes(blob.body, blob.size);
  const length = parsed.end - parsed.start + 1;
  assert.inRange(
    length,
    1,
    bytes.byteLength,
    'byte range slice must fit within buffered report asset'
  );
  const slice = new Uint8Array(length);
  slice.set(bytes.subarray(parsed.start, parsed.end + 1));
  headers.set('Content-Length', String(slice.byteLength));
  headers.set(
    'Content-Range',
    `bytes ${String(parsed.start)}-${String(parsed.end)}/${String(blob.size)}`
  );
  return new Response(slice, { status: 206, headers });
}

async function respondWithBlob(
  request: Request,
  blob: StoredObject,
  headers: Headers
): Promise<Response> {
  const rangeHeader = request.headers.get('range');
  if (rangeHeader !== null && request.method === 'GET') {
    return respondWithRange(rangeHeader, blob, headers);
  }
  const isHead = request.method === 'HEAD';
  if (isHead) await blob.body.cancel();
  headers.set('Content-Length', String(blob.size));
  return new Response(isHead ? null : blob.body, { status: 200, headers });
}

export async function serveLiveJourneyReport(
  request: Request,
  open: () => Promise<Pick<ObjectStore, 'get'> | null>
): Promise<Response> {
  const target = resolveReportTarget(new URL(request.url).pathname);
  if (target === null) return notFoundResponse();
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }
  try {
    const store = await open();
    if (store === null) throw new Error('Missing live journey report store');
    const blob = await store.get(target.key);
    if (blob === null) return notFoundResponse();
    return await respondWithBlob(
      request,
      blob,
      baseHeaders(target.extension, target.contentType)
    );
  } catch {
    return new Response(null, {
      status: 503,
      headers: {
        'Retry-After': '5',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }
}
