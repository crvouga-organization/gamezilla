import type { Timers } from '@platform/clock-shared/types';
import {
  beginSyncMeasurement,
  recordSyncTransport,
} from '@platform/observability-shared/metric-contract';
import { withSpan } from '@platform/observability-shared/span';
import type { PubSubMux } from '@platform/pubsub-shared/interface';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import {
  BlobRefusedError,
  isBlobRefusalCode,
} from '@platform/sync-engine-shared/failures';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { postQueriesVia } from '@platform/sync-engine-wire-client/post-query-batch';
import type { PostQueries } from '@platform/sync-engine-wire-client/query-wire-response';
import { SyncApiAuthError } from '@platform/sync-engine-wire-client/sync-api-auth-error';
import {
  createBlobTransport,
  decodeSync,
  encodedUpload,
  syncLimitError,
  throwForServerError,
  warmSyncWireReady,
} from '@platform/sync-engine-wire-client/sync-wire-client';
import { validMutationResponse } from '@platform/sync-engine-wire-client/valid-mutation-response';
import type { PostMutations } from './mutation-upload-queue';
import { readPhase } from './sync-phases';

export { SyncApiAuthError } from '@platform/sync-engine-wire-client/sync-api-auth-error';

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
  readonly getMux?: (() => PubSubMux | null | undefined) | undefined;
  readonly onAuthHttpStatus?:
    | ((status: number, accountId?: string) => void)
    | undefined;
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
  readonly postQueries: PostQueries;
  readonly postMutations: PostMutations;
  readonly blobs: BlobTransport;
};

type SyncRequest = {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  readonly signal?: AbortSignal | null | undefined;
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
  request.signal?.throwIfAborted();
  return args.options.fetchFn(`${args.options.getBaseUrl()}${request.path}`, {
    method: request.method,
    ...(request.signal ? { signal: request.signal } : {}),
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

type AuthStatus = Pick<CreateSyncHttpClientOptions, 'onAuthHttpStatus'> & {
  readonly accountId: string | null;
};

async function throwForUnauthorized(
  response: Response,
  authStatus?: AuthStatus
): Promise<never> {
  const json = await readJsonRecord(response);
  if (json.reason === 'upgrade_required') {
    throw new SyncApiAuthError('upgrade_required');
  }
  if (authStatus !== undefined && authStatus.accountId !== null) {
    authStatus.onAuthHttpStatus?.(
      response.status,
      authStatus.accountId.length > 0 ? authStatus.accountId : undefined
    );
  }
  throw new SyncApiAuthError(
    json.reason === 'revoked' ? 'revoked' : 'expired',
    typeof json.message === 'string' ? json.message : undefined
  );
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
  path: string,
  authStatus?: AuthStatus
): Promise<void> {
  await throwIfBlobRefused(response);
  if (response.status === 401) await throwForUnauthorized(response, authStatus);
  if (response.status === 429 || response.status === 413)
    throw syncLimitError(
      response,
      response.status === 413 ? (await readJsonRecord(response)).maxBytes : null
    );
  if (response.status >= 500) await throwForServerError(response, path);
  if (!response.ok) await throwForFailedStatus(response, path);
}

type AuthedSend = {
  readonly options: CreateSyncHttpClientOptions;
  readonly anonIdHeader: string;
  readonly request: SyncRequest;
  readonly deps: { readonly now: () => number; readonly timers: Timers };
  readonly deviceId: string | null;
  readonly accountId: string | null;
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
  const { options, request, accountId } = args;
  const response = await postJson(args);
  await throwForFailure(response, request.path, {
    onAuthHttpStatus: options.onAuthHttpStatus,
    accountId,
  });
  return decodeSync(response, request.queryCount);
}

type MeasuredStage = {
  readonly stage: 'read' | 'write';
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
  readonly authStatus: AuthStatus;
}): Promise<unknown> {
  const { response, request, finish, measured, authStatus } = args;
  try {
    await throwForFailure(response, request.path, authStatus);
    const decode = () => decodeSync(response, request.queryCount);
    const result = await (measured?.stage === 'read'
      ? readPhase('read-decode', decode)
      : decode());
    finish?.(measured?.success?.(result) ?? true);
    return result;
  } catch (error) {
    finish?.(false);
    throw error;
  }
}

async function handleFirstUnauthorized(
  first: Response,
  args: {
    readonly send: AuthedSend;
    readonly bearer: string | null;
    readonly finishFirst: ReturnType<typeof beginSyncMeasurement> | undefined;
    readonly measured?: MeasuredStage | undefined;
  }
): Promise<unknown> {
  const refusal: unknown = await first.json().catch(() => null);
  if (isUpgradeRequiredRefusal(refusal)) {
    args.finishFirst?.(false);
    throw new SyncApiAuthError('upgrade_required');
  }
  args.finishFirst?.discard();
  args.send.request.signal?.throwIfAborted();
  return retryAuthedOnUnauthorized({
    send: args.send,
    bearer: args.bearer,
    measured: args.measured,
  });
}

function postFirst(
  send: AuthedSend,
  paths: SyncHttpClientPaths,
  bearer: string | null,
  stage?: MeasuredStage['stage']
): Promise<Response> {
  const http = (outcome: 'http' | 'fallback') => {
    if (stage !== undefined) recordSyncTransport(stage, outcome);
    return postJson({ ...send, bearer });
  };
  const mux = send.options.getMux?.();
  if (!mux?.isEnabled() || mux.syncHttp === undefined) return http('http');
  const { signal, ...request } = send.request;
  signal?.throwIfAborted();
  return mux
    .syncHttp({
      ...request,
      queryPath: paths.query,
      mutationsPath: paths.mutations,
      bearer,
    })
    .then((response) => {
      if (response === null) return http('fallback');
      if (stage !== undefined)
        recordSyncTransport(stage, response.ok ? 'socket_ok' : 'socket_error');
      return response;
    });
}

async function sendAuthed(
  options: CreateSyncHttpClientOptions,
  anonIdHeader: string,
  request: SyncRequest,
  measured?: MeasuredStage
): Promise<unknown> {
  request.signal?.throwIfAborted();
  const paths = options.paths ?? DEFAULT_PATHS;
  const deps = { now: options.now, timers: options.timers };
  const deviceId = options.auth.getDeviceId();
  const accountId = options.auth.getAccountId();
  const bearer = await resolveBearerToken(
    options.auth,
    options.getFreshAuthToken,
    deps
  );
  const send: AuthedSend = {
    options,
    anonIdHeader,
    request,
    deps,
    deviceId,
    accountId,
  };
  const finishFirst =
    measured === undefined ? undefined : beginSyncMeasurement(measured.stage);
  let first: Response;
  try {
    const post = () => postFirst(send, paths, bearer, measured?.stage);
    first = await (measured?.stage === 'read'
      ? readPhase('read-answer', post, (answer) => answer.status !== 401)
      : post());
  } catch (error) {
    finishFirst?.(false);
    throw error;
  }
  if (first.status === 401 && options.getFreshAuthToken !== undefined) {
    return handleFirstUnauthorized(first, {
      send,
      bearer,
      finishFirst,
      measured,
    });
  }
  return readAuthedResult({
    response: first,
    request,
    finish: finishFirst,
    measured,
    authStatus: { onAuthHttpStatus: options.onAuthHttpStatus, accountId },
  });
}

export function warmSyncClient(): Promise<void> {
  return warmSyncWireReady();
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
    postMutations: (mutations, signal) =>
      withSpan('sync.work.write', async () =>
        sendAuthed(
          options,
          anonIdHeader,
          {
            method: 'POST',
            path: paths.mutations,
            signal,
            body: await encodedUpload(mutations),
          },
          {
            stage: 'write',
            success: (result) => validMutationResponse(result, mutations),
          }
        )
      ),
    blobs: createBlobTransport(blobBase, blobRequest),
  };
}
