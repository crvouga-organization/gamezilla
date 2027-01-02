import type { Topic } from '@platform/pubsub-shared/topic';
import type {
  MuxClientFrame,
  SyncHttpReason,
} from '@platform/pubsub-websocket-shared/wire';

export { WS_CLOSE_AUTH_REVOKED } from '@platform/pubsub-websocket-shared/wire';

const MAX_IDENTITY_FIELD_LENGTH = 128;
export const USER_TOPIC_PREFIX = 'user:';
const AUTH_REVOCATION_EVENT = 'auth.revocation';

export type HubMuxIdentity = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
};

type HubMuxRevoked = {
  readonly kind: 'revoked';
  readonly reason: string;
  readonly epoch: number;
};

export type HubMuxSyncOutcome =
  | { readonly kind: 'ok'; readonly status: number; readonly results: unknown }
  | {
      readonly kind: 'http';
      readonly reason: SyncHttpReason;
      readonly rebind?: true;
    }
  | HubMuxRevoked;

export type HubMuxObsOutcome =
  | { readonly kind: 'ok' }
  | { readonly kind: 'full' }
  | HubMuxRevoked;

export type HubMuxRebindOutcome = { readonly kind: 'ok' } | HubMuxRevoked;

export type HubMuxGrantsOutcome =
  | { readonly kind: 'ok'; readonly topics: readonly Topic[] | null }
  | { readonly kind: 'retry'; readonly rebind?: true }
  | HubMuxRevoked;

const GRANTS_BYTES_AT_MOST = 1_800;
const BYTES_BESIDE_A_TOPIC = 8;

function bytesOfTopic(topic: Topic): number {
  const isPlain = [...topic].every((letter) => letter.charCodeAt(0) <= 0xff);
  return topic.length * (isPlain ? 1 : 2) + BYTES_BESIDE_A_TOPIC;
}

export function grantsThatFit(
  grants: readonly Topic[] | null,
  reservedBytes = 0
): readonly Topic[] | null {
  if (grants === null) return null;
  const budget = Math.max(0, GRANTS_BYTES_AT_MOST - reservedBytes);
  let bytes = 0;
  const tooMany = grants.findIndex((topic) => {
    bytes += bytesOfTopic(topic);
    return bytes > budget;
  });
  return tooMany === -1 ? grants : grants.slice(0, tooMany);
}

export type HubMuxHandler = {
  readonly requestNames?: readonly string[] | undefined;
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
  readonly refreshGrants?: (
    identity: HubMuxIdentity,
    connId?: string
  ) => Promise<HubMuxGrantsOutcome>;
};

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
