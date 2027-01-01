import { assert } from '@platform/assert-shared/singleton';
import type { ServerHttp } from '@product/app-module-shared/sync';

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const MAX_RESPONSE_BODY_BYTES = 100 * 1024 * 1024;

function abortReasonOf(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  return new DOMException('The operation was aborted.', 'AbortError');
}

function isAbortError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return err instanceof Error && err.name === 'AbortError';
}

function bufferToBytes(buffer: ArrayBuffer): Uint8Array {
  assert.inRange(
    buffer.byteLength,
    0,
    MAX_RESPONSE_BODY_BYTES,
    'HTTP body buffer length exceeds maximum allowed size'
  );
  return new Uint8Array(buffer, 0, buffer.byteLength);
}

async function bodyInitToBytes(init: unknown): Promise<Uint8Array | null> {
  if (init == null) return null;
  if (typeof init === 'string') return new TextEncoder().encode(init);
  if (typeof ArrayBuffer !== 'undefined' && init instanceof ArrayBuffer) {
    return bufferToBytes(init);
  }
  if (typeof Uint8Array !== 'undefined' && ArrayBuffer.isView(init)) {
    return new Uint8Array(init.buffer, init.byteOffset, init.byteLength);
  }
  if (typeof Blob !== 'undefined' && init instanceof Blob) {
    const buffer = await init.arrayBuffer();
    return bufferToBytes(buffer);
  }
  return null;
}

async function readResponseBuffer(res: Response): Promise<ArrayBuffer | null> {
  try {
    return await res.clone().arrayBuffer();
  } catch {
    try {
      return await res.arrayBuffer();
    } catch {
      return null;
    }
  }
}

async function readResponseBytes(res: Response): Promise<Uint8Array> {
  const bodyInit: unknown = '_bodyInit' in res ? res._bodyInit : undefined;
  const fromInit = await bodyInitToBytes(bodyInit);
  if (fromInit !== null) return fromInit;
  const buffer = await readResponseBuffer(res);
  return buffer === null ? new Uint8Array(0) : bufferToBytes(buffer);
}

async function materializeResponse(res: Response): Promise<Response> {
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  if (NULL_BODY_STATUSES.has(res.status)) {
    return new Response(null, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
  const bytes = await readResponseBytes(res);
  assert.inRange(
    bytes.byteLength,
    0,
    MAX_RESPONSE_BODY_BYTES,
    'materialized response byte length exceeds maximum allowed size'
  );
  return new Response(bytes.slice(), {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function raceWithSignal<T>(
  start: () => Promise<T>,
  signal: AbortSignal
): Promise<T> {
  if (signal.aborted) return Promise.reject(abortReasonOf(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(abortReasonOf(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    start().then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export type RequestHandler = (request: Request) => Response | Promise<Response>;
export type RunRequest = (
  respond: () => Promise<Response>
) => Promise<Response>;

async function serveRequest(
  request: Request,
  handler: RequestHandler
): Promise<Response> {
  request.signal.throwIfAborted();
  try {
    const response = await handler(request);
    request.signal.throwIfAborted();
    return await materializeResponse(response);
  } catch (err) {
    if (isAbortError(err, request.signal)) throw err;
    return new Response('Internal server error', { status: 500 });
  }
}

export function serveFetch(
  handler: RequestHandler,
  run: RunRequest = (respond) => respond()
): ServerHttp {
  return async (input, init) => {
    const request =
      input instanceof Request && init === undefined
        ? input
        : new Request(input, init);
    return raceWithSignal(
      async () => run(() => serveRequest(request, handler)),
      request.signal
    );
  };
}
