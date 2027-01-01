import { crash } from '@platform/assert-shared/crash';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  type ClientFrame,
  frameBytesAtMost,
  type HubFrame,
  MAX_CLIENT_FRAME_BYTES,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
  type MuxClientFrame,
  type SyncHttpReason,
  WS_CLOSE_AUTH_REVOKED,
} from '@platform/pubsub-websocket-shared/wire';

export {
  frameBytesAtMost,
  MAX_CLIENT_FRAME_BYTES,
  MAX_MUX_REBIND_BYTES,
  MAX_MUX_SYNC_BYTES,
  MAX_MUX_TELEMETRY_BYTES,
  WS_CLOSE_AUTH_REVOKED,
};

export const HUB_LISTEN_ONLY_HEADER = 'x-pubsub-listen-only';
export const HUB_MUX_HEADER = 'x-pubsub-mux';
export const HUB_MUX_IDENTITY_HEADER = 'x-pubsub-mux-identity';

export const DEFAULT_MAX_CONCURRENT_MUX = 12;
export const MAX_CONCURRENT_MUX_LIMIT = 16;
export const MAX_SOCKET_MUX_IN_FLIGHT = 4;

const MAX_IDENTITY_FIELD_LENGTH = 128;
export const USER_TOPIC_PREFIX = 'user:';
const AUTH_REVOCATION_EVENT = 'auth.revocation';

export type HubMuxIdentity = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
};

export type HubMuxRevoked = {
  readonly kind: 'revoked';
  readonly reason: string;
  readonly epoch: number;
};

export type HubMuxSyncOutcome =
  | { readonly kind: 'ok'; readonly status: number; readonly results: unknown }
  | { readonly kind: 'http'; readonly reason: SyncHttpReason }
  | HubMuxRevoked;

export type HubMuxObsOutcome =
  | { readonly kind: 'ok' }
  | { readonly kind: 'full' }
  | HubMuxRevoked;

export type HubMuxRebindOutcome = { readonly kind: 'ok' } | HubMuxRevoked;

export type HubMuxHandler = {
  readonly syncQuery: (
    identity: HubMuxIdentity,
    request: Extract<MuxClientFrame, { readonly op: 'sync.q' }>,
    connId?: string
  ) => Promise<HubMuxSyncOutcome>;
  readonly syncMutate: (
    identity: HubMuxIdentity,
    request: Extract<MuxClientFrame, { readonly op: 'sync.m' }>,
    connId?: string
  ) => Promise<HubMuxSyncOutcome>;
  readonly obsBeat: (
    identity: HubMuxIdentity,
    request: Extract<MuxClientFrame, { readonly op: 'obs.beat' }>,
    connId?: string
  ) => Promise<HubMuxObsOutcome>;
  readonly obsEnd: (
    identity: HubMuxIdentity,
    connId?: string
  ) => Promise<HubMuxObsOutcome>;
  readonly obsTelemetry: (
    identity: HubMuxIdentity,
    request: Extract<MuxClientFrame, { readonly op: 'obs.tel' }>,
    connId?: string
  ) => Promise<HubMuxObsOutcome>;
  readonly authRebind: (
    identity: HubMuxIdentity,
    token: string,
    connId?: string
  ) => Promise<HubMuxRebindOutcome>;
};

export function decodeHubListenOnly(raw: string | null): boolean {
  return raw === '1';
}

export function decodeHubMux(raw: string | null): boolean {
  return raw === '1';
}

function isIdentityId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_IDENTITY_FIELD_LENGTH
  );
}

export function encodeHubMuxIdentity(identity: HubMuxIdentity): string {
  return JSON.stringify({
    a: identity.actorId,
    d: identity.deviceId,
    u: identity.accountId,
  });
}

function isPlainObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fieldOf(value: object, key: string): unknown {
  return Reflect.get(value, key);
}

function parseJsonObject(raw: string): object | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function identityFromFields(
  actorId: unknown,
  deviceId: unknown,
  accountId: unknown
): HubMuxIdentity | null {
  if (!isIdentityId(actorId) || !isIdentityId(deviceId)) return null;
  if (accountId !== null && !isIdentityId(accountId)) return null;
  return { actorId, deviceId, accountId };
}

export function decodeHubMuxIdentity(
  raw: string | null
): HubMuxIdentity | null {
  if (raw === null || raw.length === 0 || raw.length > 512) return null;
  const parsed = parseJsonObject(raw);
  if (parsed === null) return null;
  return identityFromFields(
    fieldOf(parsed, 'a'),
    fieldOf(parsed, 'd'),
    fieldOf(parsed, 'u')
  );
}

export function parseStoredMuxIdentity(value: unknown): HubMuxIdentity | null {
  if (!isPlainObject(value)) return null;
  return identityFromFields(
    fieldOf(value, 'actorId'),
    fieldOf(value, 'deviceId'),
    fieldOf(value, 'accountId')
  );
}

export function isMuxFrame(frame: ClientFrame): frame is MuxClientFrame {
  return (
    frame.op === 'obs.beat' ||
    frame.op === 'obs.end' ||
    frame.op === 'obs.tel' ||
    frame.op === 'sync.q' ||
    frame.op === 'sync.m' ||
    frame.op === 'auth.rebind'
  );
}

export function muxByteLimitOf(frame: MuxClientFrame): number {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') return MAX_MUX_SYNC_BYTES;
  return frame.op === 'auth.rebind'
    ? MAX_MUX_REBIND_BYTES
    : MAX_MUX_TELEMETRY_BYTES;
}

export type RevocationNotice = {
  readonly reason: string;
  readonly epoch: number;
};

function validRevocationEpoch(rawEpoch: unknown): number {
  return typeof rawEpoch === 'number' &&
    Number.isSafeInteger(rawEpoch) &&
    rawEpoch >= 0
    ? rawEpoch
    : 0;
}

function validRevocationReason(reason: unknown): reason is string {
  return typeof reason === 'string' && reason.length > 0 && reason.length <= 64;
}

function parseRevocationPayload(
  parsed: object,
  accountId: string
): RevocationNotice | null {
  if (
    fieldOf(parsed, 'type') !== AUTH_REVOCATION_EVENT ||
    fieldOf(parsed, 'accountId') !== accountId
  ) {
    return null;
  }
  const reason = fieldOf(parsed, 'reason');
  const issuedAtMs = fieldOf(parsed, 'issuedAtMs');
  if (
    !validRevocationReason(reason) ||
    typeof issuedAtMs !== 'number' ||
    !Number.isFinite(issuedAtMs)
  ) {
    return null;
  }
  return { reason, epoch: validRevocationEpoch(fieldOf(parsed, 'epoch')) };
}

export function revocationOf(
  topic: Topic,
  data: string
): RevocationNotice | null {
  if (!topic.startsWith(USER_TOPIC_PREFIX)) return null;
  if (!data.includes(AUTH_REVOCATION_EVENT)) return null;
  const accountId = topic.slice(USER_TOPIC_PREFIX.length);
  if (accountId.length === 0) return null;
  const parsed = parseJsonObject(data);
  return parsed === null ? null : parseRevocationPayload(parsed, accountId);
}

type RateBucketKind = 'sync' | 'obs' | 'tel' | 'rebind';
type RateRule = { readonly limit: number; readonly windowMs: number };
type RateWindow = { count: number; resetAt: number };

const MUX_RATE_RULES: Readonly<Record<RateBucketKind, RateRule>> = {
  sync: { limit: 30, windowMs: 10_000 },
  obs: { limit: 6, windowMs: 10_000 },
  tel: { limit: 6, windowMs: 10_000 },
  rebind: { limit: 4, windowMs: 60_000 },
};

function rateBucketOf(frame: MuxClientFrame): RateBucketKind {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') return 'sync';
  if (frame.op === 'obs.tel') return 'tel';
  if (frame.op === 'auth.rebind') return 'rebind';
  return 'obs';
}

function clampMaxConcurrent(value: number | undefined): number {
  const raw = value ?? DEFAULT_MAX_CONCURRENT_MUX;
  if (!Number.isFinite(raw)) return DEFAULT_MAX_CONCURRENT_MUX;
  return Math.min(MAX_CONCURRENT_MUX_LIMIT, Math.max(1, Math.trunc(raw)));
}

export class MuxGate {
  private readonly maxConcurrent: number;
  private inFlight = 0;
  private readonly socketInFlight = new Map<string, number>();
  private readonly socketLimits = new Map<
    string,
    Partial<Record<RateBucketKind, RateWindow>>
  >();

  constructor(
    private readonly now: (() => number) | null,
    maxConcurrent?: number
  ) {
    crash(now === null || typeof now === 'function', 'mux gate clock');
    this.maxConcurrent = clampMaxConcurrent(maxConcurrent);
  }

  tryAcquire(connId: string, frame: MuxClientFrame): boolean {
    crash(connId.length > 0, 'mux gate connection id');
    if (!this.allowRate(connId, rateBucketOf(frame))) return false;
    if (this.inFlight >= this.maxConcurrent) return false;
    const current = this.socketInFlight.get(connId) ?? 0;
    if (current >= MAX_SOCKET_MUX_IN_FLIGHT) return false;
    this.inFlight += 1;
    this.socketInFlight.set(connId, current + 1);
    return true;
  }

  release(connId: string): void {
    crash(connId.length > 0, 'mux gate release connection id');
    this.inFlight = Math.max(0, this.inFlight - 1);
    const current = this.socketInFlight.get(connId) ?? 0;
    if (current <= 1) this.socketInFlight.delete(connId);
    else this.socketInFlight.set(connId, current - 1);
  }

  forget(connId: string): void {
    this.socketLimits.delete(connId);
    this.socketInFlight.delete(connId);
  }

  private allowRate(connId: string, kind: RateBucketKind): boolean {
    if (this.now === null) return false;
    const nowMs = this.now();
    const rule = MUX_RATE_RULES[kind];
    let buckets = this.socketLimits.get(connId);
    if (buckets === undefined) {
      buckets = {};
      this.socketLimits.set(connId, buckets);
    }
    const existing = buckets[kind];
    if (existing === undefined || existing.resetAt <= nowMs) {
      buckets[kind] = { count: 1, resetAt: nowMs + rule.windowMs };
      return true;
    }
    if (existing.count >= rule.limit) return false;
    existing.count += 1;
    return true;
  }
}

export type StoredConnection = {
  readonly grants: readonly Topic[] | null;
  readonly listenOnly?: boolean;
  readonly mux?: boolean;
  readonly identity?: HubMuxIdentity;
};

export type LoadedConnection = {
  readonly grants: ReadonlySet<Topic> | null;
  readonly listenOnly: boolean;
  readonly mux: boolean;
  readonly identity: HubMuxIdentity | null;
};

function isValidGrants(grants: unknown): boolean {
  return (
    grants === null ||
    (Array.isArray(grants) && grants.every((t) => typeof t === 'string'))
  );
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}

function isStoredConnection(value: unknown): value is StoredConnection {
  if (typeof value !== 'object' || value === null || !('grants' in value)) {
    return false;
  }
  return (
    isValidGrants(value.grants) &&
    isOptionalBoolean('listenOnly' in value ? value.listenOnly : undefined) &&
    isOptionalBoolean('mux' in value ? value.mux : undefined)
  );
}

export function readLoadedConnection(
  stored: unknown
): LoadedConnection | undefined {
  if (!isStoredConnection(stored)) return undefined;
  const identity =
    stored.mux === true ? parseStoredMuxIdentity(stored.identity) : null;
  return {
    grants: stored.grants === null ? null : new Set(stored.grants),
    listenOnly: stored.listenOnly === true,
    mux: stored.mux === true && identity !== null,
    identity,
  };
}

export type MuxDispatchResult =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'revoked';
      readonly reason: string;
      readonly epoch: number;
    }
  | { readonly kind: 'frame'; readonly frame: HubFrame };

async function runSyncMux(
  handler: HubMuxHandler,
  identity: HubMuxIdentity,
  frame: Extract<MuxClientFrame, { readonly op: 'sync.q' | 'sync.m' }>,
  connId?: string
): Promise<MuxDispatchResult> {
  const outcome =
    frame.op === 'sync.q'
      ? await handler.syncQuery(identity, frame, connId)
      : await handler.syncMutate(identity, frame, connId);
  if (outcome.kind === 'revoked') return outcome;
  if (outcome.kind === 'http') {
    return {
      kind: 'frame',
      frame: { op: 'sync.http', id: frame.id, reason: outcome.reason },
    };
  }
  return {
    kind: 'frame',
    frame: {
      op: frame.op === 'sync.q' ? 'sync.qr' : 'sync.mr',
      id: frame.id,
      status: outcome.status,
      results: outcome.results,
    },
  };
}

async function runObsMux(
  handler: HubMuxHandler,
  identity: HubMuxIdentity,
  frame: Extract<
    MuxClientFrame,
    { readonly op: 'obs.beat' | 'obs.end' | 'obs.tel' }
  >,
  connId?: string
): Promise<MuxDispatchResult> {
  const outcome =
    frame.op === 'obs.beat'
      ? await handler.obsBeat(identity, frame, connId)
      : frame.op === 'obs.end'
        ? await handler.obsEnd(identity, connId)
        : await handler.obsTelemetry(identity, frame, connId);
  if (outcome.kind === 'revoked') return outcome;
  return outcome.kind === 'full'
    ? { kind: 'frame', frame: { op: 'obs.full' } }
    : { kind: 'none' };
}

export async function runMuxHandler(
  handler: HubMuxHandler,
  identity: HubMuxIdentity,
  frame: MuxClientFrame,
  connId?: string
): Promise<MuxDispatchResult> {
  if (frame.op === 'sync.q' || frame.op === 'sync.m') {
    return runSyncMux(handler, identity, frame, connId);
  }
  if (frame.op === 'auth.rebind') {
    const outcome = await handler.authRebind(identity, frame.token, connId);
    return outcome.kind === 'revoked' ? outcome : { kind: 'none' };
  }
  return runObsMux(handler, identity, frame, connId);
}
