import type {
  HubMuxGrantsOutcome,
  HubMuxHandler,
  HubMuxIdentity,
  HubMuxObsOutcome,
  HubMuxRebindOutcome,
  HubMuxSyncOutcome,
} from '@platform/pubsub-websocket-server/hub-listen-only';
import {
  frameBytesAtMost,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
} from '@platform/pubsub-websocket-server/mux-gate';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { liveHeartbeatSchema } from '@product/observatory-shared/live-session';
import { dispatchLiveSearch } from './live-search-request';

const MUX_INTERNAL_ORIGIN = 'https://mux.internal';
const TELEMETRY_SIGNALS = new Set<string>(['traces', 'logs', 'metrics']);

export type AppMuxHandlerDeps = {
  readonly reserveOpponentSearch?: boolean;
  readonly dispatch: (request: Request) => Promise<Response>;
  readonly verifySession: (
    identity: HubMuxIdentity,
    token: string
  ) => Promise<HubMuxRebindOutcome>;
  readonly refreshGrants?:
    | ((
        identity: HubMuxIdentity,
        token: string | undefined
      ) => Promise<HubMuxGrantsOutcome>)
    | undefined;
  readonly ingestTelemetry: (
    signal: string,
    payload: unknown
  ) => Promise<number>;
  readonly tokenFor: (connId: string) => string | undefined;
  readonly setToken: (connId: string, token: string) => void;
  readonly deleteToken: (connId: string) => void;
  readonly isEnabledFor?: ((identity: HubMuxIdentity) => boolean) | undefined;
  readonly onWarn?:
    | ((message: string, details: Readonly<Record<string, unknown>>) => void)
    | undefined;
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function extractMuxBearerToken(request: Request): string | undefined {
  const header = request.headers.get('Authorization');
  if (header !== null && header.startsWith('Bearer ')) {
    const trimmed = header.slice('Bearer '.length).trim();
    if (trimmed.length > 0) return trimmed;
  }
  try {
    const param = new URL(request.url).searchParams.get('token')?.trim() ?? '';
    return param.length > 0 ? param : undefined;
  } catch {
    return undefined;
  }
}

function authHeaders(
  identity: HubMuxIdentity,
  token: string | undefined,
  extra?: Readonly<Record<string, string>>
): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json',
    [ANON_ID_HEADER]: identity.deviceId,
    ...extra,
  });
  if (token !== undefined && token.length > 0) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function revokedReasonOf(body: unknown): string {
  if (
    isPlainRecord(body) &&
    typeof body['message'] === 'string' &&
    body['message'].toLowerCase().includes('deleted')
  ) {
    return 'account_withdrawn';
  }
  return 'session_revoked';
}

function mapSyncUnauthorized(
  body: unknown,
  connId: string | undefined,
  deleteToken: (id: string) => void
): HubMuxSyncOutcome {
  const reason = isPlainRecord(body) ? body['reason'] : undefined;
  if (reason === 'revoked') {
    if (connId !== undefined) deleteToken(connId);
    return { kind: 'revoked', reason: revokedReasonOf(body), epoch: 0 };
  }
  return { kind: 'ok', status: 401, results: body };
}

async function mapSyncResponse(
  response: Response,
  connId: string | undefined,
  deleteToken: (id: string) => void
): Promise<HubMuxSyncOutcome> {
  if (response.status === 413) {
    await response.body?.cancel();
    return { kind: 'http', reason: 'too_large' };
  }
  if (response.status === 429 || response.status >= 500) {
    await response.body?.cancel();
    return { kind: 'http', reason: 'busy' };
  }
  const body = await readJsonSafe(response);
  if (response.status === 401) {
    return mapSyncUnauthorized(body, connId, deleteToken);
  }
  return { kind: 'ok', status: response.status, results: body };
}

function canExecuteFor(
  deps: AppMuxHandlerDeps,
  identity: HubMuxIdentity,
  connId: string | undefined
):
  | { readonly ok: true; readonly token: string | undefined }
  | { readonly ok: false; readonly rebind?: true } {
  if (deps.isEnabledFor !== undefined && !deps.isEnabledFor(identity)) {
    return { ok: false };
  }
  const token = connId === undefined ? undefined : deps.tokenFor(connId);
  if (identity.accountId !== null && token === undefined)
    return { ok: false, rebind: true };
  return { ok: true, token };
}

function validLiveSearch(input: SyncDispatch, body: unknown): boolean {
  return (
    input.deps.reserveOpponentSearch === true &&
    input.path === '/api/mutations' &&
    input.connId !== undefined &&
    Object.keys(input.batch).length === 1 &&
    isPlainRecord(body) &&
    body['phase'] === 'prepare'
  );
}

type SyncDispatch = {
  readonly deps: AppMuxHandlerDeps;
  readonly identity: HubMuxIdentity;
  readonly path: '/api/query' | '/api/mutations';
  readonly rawFrame: Readonly<Record<string, unknown>>;
  readonly batch: Readonly<Record<string, unknown>>;
  readonly connId?: string | undefined;
};

async function executeSync(input: SyncDispatch): Promise<HubMuxSyncOutcome> {
  const { deps, identity, path, rawFrame, batch, connId } = input;
  if (!frameBytesAtMost(JSON.stringify(rawFrame), MAX_MUX_SYNC_BYTES)) {
    return { kind: 'http', reason: 'too_large' };
  }
  const gate = canExecuteFor(deps, identity, connId);
  if (!gate.ok)
    return {
      kind: 'http',
      reason: 'busy',
      ...(gate.rebind ? { rebind: true } : {}),
    };
  try {
    const live = Object.hasOwn(batch, RESERVE_OPPONENT_SEARCH);
    const body = live ? batch[RESERVE_OPPONENT_SEARCH] : batch;
    if (live && !validLiveSearch(input, body))
      return { kind: 'ok', status: 400, results: null };
    const request = new Request(`${MUX_INTERNAL_ORIGIN}${path}`, {
      method: 'POST',
      headers: authHeaders(identity, gate.token, {
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      }),
      body: JSON.stringify(body),
    });
    const response = live
      ? await dispatchLiveSearch(deps.dispatch, request, identity)
      : await deps.dispatch(request);
    return mapSyncResponse(response, connId, deps.deleteToken);
  } catch (error) {
    deps.onWarn?.('hub mux sync failed', { path, error: String(error) });
    return { kind: 'http', reason: 'busy' };
  }
}

async function mapObsResponse(
  response: Response,
  isHeartbeat: boolean,
  connId: string | undefined,
  deleteToken: (id: string) => void
): Promise<HubMuxObsOutcome> {
  if (response.status === 401) {
    await response.body?.cancel();
    if (connId !== undefined) deleteToken(connId);
    return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
  }
  if (isHeartbeat && response.status === 200) {
    const json = await readJsonSafe(response);
    return isPlainRecord(json) && json['full'] === true
      ? { kind: 'full' }
      : { kind: 'ok' };
  }
  await response.body?.cancel();
  return { kind: 'ok' };
}

async function executeObs(input: {
  readonly deps: AppMuxHandlerDeps;
  readonly identity: HubMuxIdentity;
  readonly path:
    | '/api/observatory-live/heartbeat'
    | '/api/observatory-live/end';
  readonly body?: string | undefined;
  readonly connId?: string | undefined;
}): Promise<HubMuxObsOutcome> {
  const { deps, identity, path, body, connId } = input;
  const gate = canExecuteFor(deps, identity, connId);
  if (!gate.ok) return { kind: 'ok' };
  try {
    const response = await deps.dispatch(
      new Request(`${MUX_INTERNAL_ORIGIN}${path}`, {
        method: 'POST',
        headers: authHeaders(identity, gate.token),
        ...(body === undefined ? {} : { body }),
      })
    );
    return mapObsResponse(
      response,
      path.endsWith('/heartbeat'),
      connId,
      deps.deleteToken
    );
  } catch (error) {
    deps.onWarn?.('hub mux obs failed', { path, error: String(error) });
    return { kind: 'ok' };
  }
}

async function executeTelemetry(
  deps: AppMuxHandlerDeps,
  identity: HubMuxIdentity,
  sample: Readonly<Record<string, unknown>>
): Promise<HubMuxObsOutcome> {
  if (deps.isEnabledFor !== undefined && !deps.isEnabledFor(identity)) {
    return { kind: 'ok' };
  }
  const serialized = JSON.stringify(sample);
  if (!frameBytesAtMost(serialized, MAX_MUX_TELEMETRY_BYTES)) {
    return { kind: 'ok' };
  }
  const signal = sample['signal'];
  const payload = sample['body'];
  if (
    typeof signal !== 'string' ||
    !TELEMETRY_SIGNALS.has(signal) ||
    payload === undefined ||
    payload === null
  ) {
    return { kind: 'ok' };
  }
  try {
    await deps.ingestTelemetry(signal, payload);
  } catch (error) {
    deps.onWarn?.('hub mux telemetry failed', { error: String(error) });
  }
  return { kind: 'ok' };
}

async function executeRebind(
  deps: AppMuxHandlerDeps,
  identity: HubMuxIdentity,
  token: string,
  connId?: string
): Promise<HubMuxRebindOutcome> {
  const trimmed = token.trim();
  if (
    trimmed.length === 0 ||
    !frameBytesAtMost(trimmed, MAX_MUX_REBIND_BYTES)
  ) {
    if (connId !== undefined) deps.deleteToken(connId);
    return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
  }
  try {
    const outcome = await deps.verifySession(identity, trimmed);
    if (outcome.kind === 'revoked') {
      if (connId !== undefined) deps.deleteToken(connId);
      return outcome;
    }
    if (connId !== undefined) deps.setToken(connId, trimmed);
    return { kind: 'ok' };
  } catch (error) {
    deps.onWarn?.('hub mux rebind failed', { error: String(error) });
    if (connId !== undefined) deps.deleteToken(connId);
    return { kind: 'revoked', reason: 'session_revoked', epoch: 0 };
  }
}

async function executeRefreshGrants(
  deps: AppMuxHandlerDeps,
  identity: HubMuxIdentity,
  connId?: string
): Promise<HubMuxGrantsOutcome> {
  if (deps.refreshGrants === undefined) return { kind: 'retry' };
  const gate = canExecuteFor(deps, identity, connId);
  if (!gate.ok) {
    return { kind: 'retry', ...(gate.rebind ? { rebind: true } : {}) };
  }
  try {
    const outcome = await deps.refreshGrants(identity, gate.token);
    if (outcome.kind === 'revoked' && connId !== undefined) {
      deps.deleteToken(connId);
    }
    return outcome;
  } catch (error) {
    deps.onWarn?.('hub mux grants refresh failed', { error: String(error) });
    return { kind: 'retry' };
  }
}

export function createAppMuxHandler(deps: AppMuxHandlerDeps): HubMuxHandler {
  return {
    requestNames: deps.reserveOpponentSearch ? [RESERVE_OPPONENT_SEARCH] : [],
    ...(deps.refreshGrants === undefined
      ? {}
      : {
          refreshGrants: (identity, connId) =>
            executeRefreshGrants(deps, identity, connId),
        }),
    syncQuery: (identity, request, connId) =>
      executeSync({
        deps,
        identity,
        path: '/api/query',
        rawFrame: request,
        batch: request.batch,
        connId,
      }),
    syncMutate: (identity, request, connId) =>
      executeSync({
        deps,
        identity,
        path: '/api/mutations',
        rawFrame: request,
        batch: request.batch,
        connId,
      }),
    obsBeat: (identity, request, connId) => {
      const parsed = liveHeartbeatSchema.safeParse({
        place: request.place,
        activity: request.activity,
        game: request.game,
      });
      if (!parsed.success) return Promise.resolve({ kind: 'ok' });
      return executeObs({
        deps,
        identity,
        path: '/api/observatory-live/heartbeat',
        body: JSON.stringify(parsed.data),
        connId,
      });
    },
    obsEnd: (identity, connId) =>
      executeObs({
        deps,
        identity,
        path: '/api/observatory-live/end',
        connId,
      }),
    obsTelemetry: (identity, request) =>
      executeTelemetry(deps, identity, request.sample),
    authRebind: (identity, token, connId) =>
      executeRebind(deps, identity, token, connId),
  };
}
