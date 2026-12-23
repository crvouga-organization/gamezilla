import type { ServerHttp } from '@libs/sub-shared-ts/sync';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const MAX_RESPONSE_BODY_BYTES = 100 * 1024 * 1024;

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function abortReasonOf(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason !== undefined) return toError(reason);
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

function raceWithSignal<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortReasonOf(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(abortReasonOf(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(toError(err));
      }
    );
  });
}

export function serveFetch(
  handler: (request: Request) => Response | Promise<Response>
): ServerHttp {
  return async (input, init) => {
    const request =
      input instanceof Request && init === undefined
        ? input
        : new Request(input, init);
    if (request.signal.aborted) {
      throw abortReasonOf(request.signal);
    }
    const isAborted = (): boolean => request.signal.aborted;
    try {
      const response = await raceWithSignal(
        Promise.resolve(handler(request)),
        request.signal
      );
      if (isAborted()) {
        throw abortReasonOf(request.signal);
      }
      return await materializeResponse(response);
    } catch (err) {
      if (isAbortError(err, request.signal)) throw err;
      const message = err instanceof Error ? err.message : String(err);
      return new Response(message, { status: 500 });
    }
  };
}
