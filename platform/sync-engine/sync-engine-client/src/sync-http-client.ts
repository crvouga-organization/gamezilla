import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import {
  beginSyncMeasurement,
  type SyncPerformanceStage,
} from '@platform/observability-shared/metric-contract';
import { withSpan } from '@platform/observability-shared/span';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import {
  BlobRefusedError,
  isBlobRefusalCode,
} from '@platform/sync-engine-shared/failures';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import {
  decodeSync,
  encodedUpload,
} from '@platform/sync-engine-wire-client/sync-wire-client';
import { validMutationResponse } from '@platform/sync-engine-wire-client/valid-mutation-response';
import type { MutationUploadRow } from './mutation-upload-queue';
import { postQueriesVia } from './post-query-batch';
import type { QueryRequest } from './subscription-runtime';
import { createBlobTransport } from './sync-blob-transport';
import { SyncHttpPayloadTooLargeError } from './sync-http-payload-too-large-error';
import { SyncHttpRateLimitError } from './sync-http-rate-limit-error';
import { SyncHttpServerError } from './sync-http-server-error';

export type SyncHttpFetch = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export type GetFreshAuthToken = (options?: {
  readonly skipCache?: boolean;
}) => Promise<string | null>;

export type SyncClientAuth = {
  readonly getAccountId: () => string | null;
  readonly getDeviceId: () => string | null;
  readonly getSessionToken: () => string | null;
};

export class SyncApiAuthError extends Error {
  readonly reason: 'expired' | 'revoked' | 'upgrade_required';
  constructor(
    reason: 'expired' | 'revoked' | 'upgrade_required',
    message?: string
  ) {
    assert.oneOf(
      reason,
      ['expired', 'revoked', 'upgrade_required'] as const,
      'sync auth error requires valid reason'
    );
    super(message ?? `auth:${reason}`);
    this.reason = reason;
  }
}

type SyncHttpClientPaths = {
  readonly query: string;
  readonly mutations: string;
  readonly blobs?: string;
};

export type CreateSyncHttpClientOptions = {
  readonly getBaseUrl: () => string;
  readonly fetchFn: SyncHttpFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly paths?: SyncHttpClientPaths | undefined;
  readonly anonIdHeader?: string | undefined;
  readonly timers: Timers;
  readonly now: () => number;
};

const FRESH_TOKEN_TIMEOUT_MS = 4_000;
const TOKEN_EXPIRY_SKEW_MS = 30_000;
const DEFAULT_PATHS = {
  query: '/api/query',
  mutations: '/api/mutations',
  blobs: '/api/blobs',
} as const;

type WireFields = {
  readonly error?: unknown;
  readonly code?: unknown;
  readonly reason?: unknown;
  readonly message?: unknown;
  readonly maxBytes?: unknown;
  readonly state?: unknown;
  readonly received?: unknown;
  readonly exp?: unknown;
};

function isRecord(value: unknown): value is WireFields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJsonRecord(response: Response): Promise<WireFields> {
  const body: unknown = await response.json().catch(() => null);
  return isRecord(body) ? body : {};
}

function sessionTokenLikelyValid(token: string, now: () => number): boolean {
  const [, segment] = token.split('.');
  if (segment === undefined) return true;
  try {
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const json = globalThis.atob(b64);
    const payload: unknown = JSON.parse(json);
    if (!isRecord(payload) || typeof payload.exp !== 'number') return true;
    return payload.exp * 1000 > now() + TOKEN_EXPIRY_SKEW_MS;
  } catch {
    return true;
  }
}
const DEFAULT_ANON_ID_HEADER = 'x-anon-id';

function raceFreshToken(
  getFresh: () => Promise<string | null>,
  timers: Timers
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: string | null): void => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const timer = timers.setTimeout(() => done(null), FRESH_TOKEN_TIMEOUT_MS);
    void getFresh()
      .then((t) => {
        timers.clearTimeout(timer);
        done(t);
      })
      .catch(() => {
        timers.clearTimeout(timer);
        done(null);
      });
  });
}

async function resolveBearerToken(
  auth: SyncClientAuth,
  getFreshAuthToken: GetFreshAuthToken | undefined,
  deps: { readonly now: () => number; readonly timers: Timers },
  options?: { readonly skipCache?: boolean }
): Promise<string | null> {
  if (auth.getAccountId() === null) return null;
  const skipCache = options?.skipCache === true;
  if (!skipCache) {
    const cached = auth.getSessionToken();
    if (
      cached !== null &&
      cached.length > 0 &&
      sessionTokenLikelyValid(cached, deps.now)
    ) {
      return cached;
    }
  }
  if (getFreshAuthToken !== undefined) {
    const fresh = await raceFreshToken(
      () => getFreshAuthToken(options),
      deps.timers
    );
    if (fresh !== null && fresh.length > 0) return fresh;
  }
  return auth.getSessionToken();
}

function authHeadersFromBearer(
  token: string | null,
  deviceId: string | null,
  anonIdHeader: string
): Record<string, string> {
  if (token !== null && token.length > 0) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (deviceId !== null && deviceId.length > 0) {
      headers[anonIdHeader] = deviceId;
    }
    return headers;
  }
  if (deviceId !== null && deviceId.length > 0) {
    return { [anonIdHeader]: deviceId };
  }
  return {};
}

export type SyncHttpClient = {
  readonly postQueries: (
    requests: readonly QueryRequest[]
  ) => Promise<readonly QueryResponse[]>;
  readonly postMutations: (
    mutations: readonly MutationUploadRow[]
  ) => Promise<unknown>;
  readonly primeReads: () => Promise<void>;
  readonly primeWrites: () => Promise<void>;
  readonly blobs: BlobTransport;
};

type SyncRequest = {
  readonly method: 'GET' | 'POST' | 'PUT' | 'OPTIONS';
  readonly path: string;
  readonly queryCount?: number;
  readonly body?: string | Uint8Array;
  readonly headers?: Readonly<Record<string, string>>;
};

type PostJsonArgs = {
  readonly options: CreateSyncHttpClientOptions;
  readonly anonIdHeader: string;
  readonly request: SyncRequest;
  readonly bearer: string | null;
  readonly deviceId: string | null;
};

function requestBody(
  body: string | Uint8Array
): string | Uint8Array<ArrayBuffer> {
  return typeof body === 'string' ? body : body.slice();
}

function postJson(args: PostJsonArgs): Promise<Response> {
  const { request } = args;
  return args.options.fetchFn(`${args.options.getBaseUrl()}${request.path}`, {
    method: request.method,
    headers: {
      'Content-Type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      ...request.headers,
      ...authHeadersFromBearer(args.bearer, args.deviceId, args.anonIdHeader),
    },
    ...(request.body === undefined ? {} : { body: requestBody(request.body) }),
  });
}

async function throwIfBlobRefused(response: Response): Promise<void> {
  if (response.status !== 422) return;
  const json = await readJsonRecord(response);
  if (json.error === 'blob' && isBlobRefusalCode(json.code))
    throw new BlobRefusedError(json.code);
}

async function throwForUnauthorized(response: Response): Promise<never> {
  const json = await readJsonRecord(response);
  if (json.reason === 'upgrade_required') {
    throw new SyncApiAuthError('upgrade_required');
  }
  throw new SyncApiAuthError(
    json.reason === 'revoked' ? 'revoked' : 'expired',
    typeof json.message === 'string' ? json.message : undefined
  );
}

function retryAfterMsOf(response: Response): number {
  const retryHeader = response.headers.get('Retry-After');
  return retryHeader !== null && /^\d+$/.test(retryHeader)
    ? Number(retryHeader) * 1_000
    : 2_000;
}

async function throwForPayloadTooLarge(response: Response): Promise<never> {
  const json = await readJsonRecord(response);
  throw new SyncHttpPayloadTooLargeError(
    typeof json.maxBytes === 'number' ? json.maxBytes : null
  );
}

async function throwForServerError(
  response: Response,
  path: string
): Promise<never> {
  const text = await response.text().catch(() => '');
  throw new SyncHttpServerError(path, response.status, text);
}

async function throwForFailedStatus(
  response: Response,
  path: string
): Promise<never> {
  const text = await response.text().catch(() => '');
  throw new Error(
    `${path} failed (${response.status})${text.length > 0 ? `: ${text}` : ''}`
  );
}

async function throwForFailure(
  response: Response,
  path: string
): Promise<void> {
  await throwIfBlobRefused(response);
  if (response.status === 401) await throwForUnauthorized(response);
  if (response.status === 429)
    throw new SyncHttpRateLimitError(retryAfterMsOf(response));
  if (response.status === 413) await throwForPayloadTooLarge(response);
  if (response.status >= 500) await throwForServerError(response, path);
  if (!response.ok) await throwForFailedStatus(response, path);
}

type AuthedSend = {
  readonly options: CreateSyncHttpClientOptions;
  readonly anonIdHeader: string;
  readonly request: SyncRequest;
  readonly deps: { readonly now: () => number; readonly timers: Timers };
  readonly deviceId: string | null;
};

function isUpgradeRequiredRefusal(refusal: unknown): boolean {
  return isRecord(refusal) && refusal.reason === 'upgrade_required';
}

function isSameDeviceBearer(
  previous: string | null,
  renewed: string | null,
  deviceId: string | null
): boolean {
  return (
    previous !== null &&
    renewed !== null &&
    previous === renewed &&
    deviceId !== null &&
    deviceId.length > 0
  );
}

async function sendNetworkRequest(
  args: AuthedSend & { readonly bearer: string | null }
): Promise<unknown> {
  const { options, anonIdHeader, request, bearer, deviceId } = args;
  const response = await postJson({
    options,
    anonIdHeader,
    request,
    bearer,
    deviceId,
  });
  await throwForFailure(response, request.path);
  return decodeSync(response, request.queryCount);
}

type MeasuredStage = {
  readonly stage: SyncPerformanceStage;
  readonly success?: (result: unknown) => boolean;
};

async function retryAuthedOnUnauthorized(args: {
  readonly send: AuthedSend;
  readonly bearer: string | null;
  readonly measured?: MeasuredStage | undefined;
}): Promise<unknown> {
  const { send, bearer, measured } = args;
  const renewed = await resolveBearerToken(
    send.options.auth,
    send.options.getFreshAuthToken,
    send.deps,
    { skipCache: true }
  );
  const retryBearer = isSameDeviceBearer(bearer, renewed, send.deviceId)
    ? null
    : renewed;
  const finishRetry =
    measured === undefined ? undefined : beginSyncMeasurement(measured.stage);
  try {
    const result = await sendNetworkRequest({
      ...send,
      bearer: retryBearer,
    });
    finishRetry?.(measured?.success?.(result) ?? true);
    return result;
  } catch (error) {
    finishRetry?.(false);
    throw error;
  }
}

async function readAuthedResult(args: {
  readonly response: Response;
  readonly request: SyncRequest;
  readonly finish: ReturnType<typeof beginSyncMeasurement> | undefined;
  readonly measured?: MeasuredStage | undefined;
}): Promise<unknown> {
  const { response, request, finish, measured } = args;
  try {
    await throwForFailure(response, request.path);
    const result = await decodeSync(response, request.queryCount);
    finish?.(measured?.success?.(result) ?? true);
    return result;
  } catch (error) {
    finish?.(false);
    throw error;
  }
}

async function sendAuthed(
  options: CreateSyncHttpClientOptions,
  anonIdHeader: string,
  request: SyncRequest,
  measured?: MeasuredStage
): Promise<unknown> {
  const deps = { now: options.now, timers: options.timers };
  const deviceId = options.auth.getDeviceId();
  const bearer = await resolveBearerToken(
    options.auth,
    options.getFreshAuthToken,
    deps
  );
  const send: AuthedSend = { options, anonIdHeader, request, deps, deviceId };
  const finishFirst =
    measured === undefined ? undefined : beginSyncMeasurement(measured.stage);
  let first: Response;
  try {
    first = await postJson({
      options,
      anonIdHeader,
      request,
      bearer,
      deviceId,
    });
  } catch (error) {
    finishFirst?.(false);
    throw error;
  }
  if (first.status === 401 && options.getFreshAuthToken !== undefined) {
    const refusal: unknown = await first.json().catch(() => null);
    if (isUpgradeRequiredRefusal(refusal)) {
      finishFirst?.(false);
      throw new SyncApiAuthError('upgrade_required');
    }
    finishFirst?.discard();
    return retryAuthedOnUnauthorized({
      send,
      bearer,
      measured,
    });
  }
  return readAuthedResult({
    response: first,
    request,
    finish: finishFirst,
    measured,
  });
}

function primeRoute(
  options: CreateSyncHttpClientOptions,
  anonIdHeader: string,
  path: string
): Promise<void> {
  const bearer =
    options.auth.getAccountId() === null
      ? null
      : options.auth.getSessionToken();
  return Promise.resolve()
    .then(() =>
      postJson({
        options,
        anonIdHeader,
        request: { method: 'OPTIONS', path },
        bearer,
        deviceId: options.auth.getDeviceId(),
      })
    )
    .then((response) => response.body?.cancel())
    .then(
      () => undefined,
      () => undefined
    );
}

export function createSyncHttpClient(
  options: CreateSyncHttpClientOptions
): SyncHttpClient {
  const paths = options.paths ?? DEFAULT_PATHS;
  const anonIdHeader = options.anonIdHeader ?? DEFAULT_ANON_ID_HEADER;
  const blobBase = paths.blobs ?? DEFAULT_PATHS.blobs;
  const blobRequest = (request: SyncRequest) =>
    sendAuthed(options, anonIdHeader, request);

  return {
    postQueries: (requests) =>
      withSpan('sync.work.read', () =>
        postQueriesVia(
          (path, body, queryCount) =>
            sendAuthed(
              options,
              anonIdHeader,
              { method: 'POST', path, body, queryCount },
              { stage: 'read' }
            ),
          paths.query,
          requests
        )
      ),
    postMutations: (mutations) =>
      withSpan('sync.work.write', async () =>
        sendAuthed(
          options,
          anonIdHeader,
          {
            method: 'POST',
            path: paths.mutations,
            body: await encodedUpload(mutations),
          },
          {
            stage: 'write',
            success: (result) => validMutationResponse(result, mutations),
          }
        )
      ),
    primeReads: () => primeRoute(options, anonIdHeader, paths.query),
    primeWrites: () => primeRoute(options, anonIdHeader, paths.mutations),
    blobs: createBlobTransport(blobBase, blobRequest),
  };
}
