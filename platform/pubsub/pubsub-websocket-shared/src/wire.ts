import type { Topic } from '@platform/pubsub-shared/topic';

export const MUX_PROTOCOL_VERSION = 1 as const;
export const WS_CLOSE_AUTH_REVOKED = 4401;

export type SyncHttpReason = 'busy' | 'too_large';

export type MuxClientFrame =
  | {
      readonly op: 'obs.beat';
      readonly place: string;
      readonly activity: string;
      readonly game: string | null;
      readonly ts: number;
    }
  | { readonly op: 'obs.end' }
  | {
      readonly op: 'obs.tel';
      readonly sample: Readonly<Record<string, unknown>>;
    }
  | {
      readonly op: 'sync.q';
      readonly id: string;
      readonly batch: Readonly<Record<string, unknown>>;
      readonly ifSeq?: string;
    }
  | {
      readonly op: 'sync.m';
      readonly id: string;
      readonly batch: Readonly<Record<string, unknown>>;
    }
  | { readonly op: 'auth.rebind'; readonly token: string }
  | { readonly op: 'grants.refresh' };

export type ClientFrame =
  | { readonly op: 'sub'; readonly topic: Topic }
  | { readonly op: 'unsub'; readonly topic: Topic }
  | { readonly op: 'pub'; readonly topic: Topic; readonly data: string }
  | { readonly op: 'look'; readonly patiently: boolean }
  | MuxClientFrame;

export type PositionsByTopic = Readonly<Record<Topic, string>>;

type Returning = { readonly returnWithinMs?: number };

type Admission = Returning & {
  readonly op: 'grants';
  readonly topics: readonly Topic[] | null;
  readonly answersLooks?: true;
  readonly mux?: typeof MUX_PROTOCOL_VERSION;
  readonly requestNames?: readonly string[];
  readonly grantsRefresh?: true;
};

type Sighting = Returning & {
  readonly op: 'seen';
  readonly positions: PositionsByTopic;
};

type MuxHubFrame =
  | {
      readonly op: 'sync.qr';
      readonly id: string;
      readonly status: number;
      readonly results: unknown;
    }
  | {
      readonly op: 'sync.mr';
      readonly id: string;
      readonly status: number;
      readonly results: unknown;
    }
  | {
      readonly op: 'sync.http';
      readonly id: string;
      readonly reason: SyncHttpReason;
      readonly rebind?: true;
    }
  | {
      readonly op: 'auth.revoked';
      readonly reason: string;
      readonly epoch: number;
    }
  | { readonly op: 'obs.full' }
  | (Returning & {
      readonly op: 'grants.updated';
      readonly topics: readonly Topic[] | null;
    })
  | {
      readonly op: 'grants.retry';
      readonly rebind?: true;
    };

export type HubFrame =
  | Admission
  | { readonly op: 'suback'; readonly topic: Topic; readonly position?: string }
  | { readonly op: 'refused'; readonly topic: Topic }
  | { readonly op: 'msg'; readonly topic: Topic; readonly data: string }
  | Sighting
  | MuxHubFrame;

export const KEEPALIVE_PING = 'ping';
export const KEEPALIVE_PONG = 'pong';

const MAX_ID_LENGTH = 128;
const MAX_LABEL_LENGTH = 64;
const MAX_REQUEST_NAMES = 16;
const MAX_TOKEN_LENGTH = 4_096;

const FORBIDDEN_MUX_FIELDS = [
  'accountId',
  'actorId',
  'deviceId',
  'userId',
  'grants',
  'mux',
  'listenOnly',
  '__proto__',
  'constructor',
  'prototype',
] as const;

export function encodeFrame(frame: ClientFrame | HubFrame): string {
  return JSON.stringify(frame);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= maxLength
  );
}

function hasForbiddenMuxField(frame: Record<string, unknown>): boolean {
  return FORBIDDEN_MUX_FIELDS.some((field) => Object.hasOwn(frame, field));
}

function isTopicList(value: unknown): value is readonly Topic[] {
  return (
    Array.isArray(value) && value.every((topic) => typeof topic === 'string')
  );
}

export function isRequestNameList(value: unknown): value is readonly string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_REQUEST_NAMES
  )
    return false;
  const names = new Set<string>();
  for (const name of value) {
    if (
      !isBoundedString(name, MAX_LABEL_LENGTH) ||
      !/^[A-Za-z][A-Za-z0-9_.:@-]*$/.test(name) ||
      Object.hasOwn(Object.prototype, name) ||
      name === 'prototype' ||
      names.has(name)
    )
      return false;
    names.add(name);
  }
  return true;
}

export function muxGrant(
  mux: unknown,
  requestNames: unknown,
  grantsRefresh?: unknown
): Pick<Admission, 'mux' | 'requestNames' | 'grantsRefresh'> {
  if (mux !== MUX_PROTOCOL_VERSION) return {};
  return {
    mux,
    ...(isRequestNameList(requestNames) ? { requestNames } : {}),
    ...(grantsRefresh === true ? { grantsRefresh: true as const } : {}),
  };
}

export function isPositionsByTopic(value: unknown): value is PositionsByTopic {
  return (
    isRecord(value) &&
    Object.values(value).every((position) => typeof position === 'string')
  );
}

function returning({ returnWithinMs }: Record<string, unknown>): Returning {
  return typeof returnWithinMs === 'number' && returnWithinMs >= 0
    ? { returnWithinMs }
    : {};
}

function parseAdmission(frame: Record<string, unknown>): Admission | null {
  const { topics, answersLooks, mux, requestNames, grantsRefresh } = frame;
  if (topics !== null && !isTopicList(topics)) return null;
  return {
    op: 'grants',
    topics,
    ...(answersLooks === true ? { answersLooks } : {}),
    ...muxGrant(mux, requestNames, grantsRefresh),
    ...returning(frame),
  };
}

function parseSighting(frame: Record<string, unknown>): Sighting | null {
  const { positions } = frame;
  return isPositionsByTopic(positions)
    ? { op: 'seen', positions, ...returning(frame) }
    : null;
}

function parseObsBeat(frame: Record<string, unknown>): MuxClientFrame | null {
  const { place, activity, game, ts } = frame;
  if (
    !isBoundedString(place, MAX_LABEL_LENGTH) ||
    !isBoundedString(activity, MAX_LABEL_LENGTH) ||
    (game !== null && !isBoundedString(game, MAX_LABEL_LENGTH)) ||
    typeof ts !== 'number' ||
    !Number.isFinite(ts) ||
    ts < 0
  ) {
    return null;
  }
  return { op: 'obs.beat', place, activity, game, ts };
}

function parseSyncRequest(
  op: 'sync.q' | 'sync.m',
  frame: Record<string, unknown>
): MuxClientFrame | null {
  const { id, batch, ifSeq } = frame;
  if (!isBoundedString(id, MAX_ID_LENGTH) || !isRecord(batch)) return null;
  if (op === 'sync.m') return { op, id, batch };
  if (ifSeq !== undefined && !isBoundedString(ifSeq, MAX_LABEL_LENGTH)) {
    return null;
  }
  return ifSeq === undefined ? { op, id, batch } : { op, id, batch, ifSeq };
}

function parseMuxClientFrame(
  op: string,
  frame: Record<string, unknown>
): MuxClientFrame | null {
  if (hasForbiddenMuxField(frame)) return null;
  if (op === 'obs.end') return { op: 'obs.end' };
  if (op === 'obs.beat') return parseObsBeat(frame);
  if (op === 'obs.tel') {
    return isRecord(frame['sample'])
      ? { op: 'obs.tel', sample: frame['sample'] }
      : null;
  }
  if (op === 'sync.q' || op === 'sync.m') return parseSyncRequest(op, frame);
  if (op === 'auth.rebind') {
    return isBoundedString(frame['token'], MAX_TOKEN_LENGTH)
      ? { op: 'auth.rebind', token: frame['token'] }
      : null;
  }
  if (op === 'grants.refresh') {
    return Object.hasOwn(frame, 'topics') ? null : { op: 'grants.refresh' };
  }
  return null;
}

function isSyncHttpReason(value: unknown): value is SyncHttpReason {
  return value === 'busy' || value === 'too_large';
}

function isHttpStatus(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 100 &&
    value <= 599
  );
}

function isMuxOp(op: unknown): op is string {
  return (
    typeof op === 'string' &&
    (op.startsWith('obs.') ||
      op.startsWith('sync.') ||
      op.startsWith('auth.') ||
      op.startsWith('grants.'))
  );
}

function parseSyncReply(
  op: 'sync.qr' | 'sync.mr',
  frame: Record<string, unknown>
): MuxHubFrame | null {
  if (
    !isBoundedString(frame['id'], MAX_ID_LENGTH) ||
    !isHttpStatus(frame['status']) ||
    !Object.hasOwn(frame, 'results')
  ) {
    return null;
  }
  return {
    op,
    id: frame['id'],
    status: frame['status'],
    results: frame['results'],
  };
}

function parseAuthRevoked(frame: Record<string, unknown>): MuxHubFrame | null {
  const { reason, epoch } = frame;
  if (
    !isBoundedString(reason, MAX_LABEL_LENGTH) ||
    typeof epoch !== 'number' ||
    !Number.isSafeInteger(epoch) ||
    epoch < 0
  ) {
    return null;
  }
  return { op: 'auth.revoked', reason, epoch };
}

function parseMuxHubFrame(
  op: string,
  frame: Record<string, unknown>
): MuxHubFrame | null {
  if (op === 'obs.full') return { op: 'obs.full' };
  if (op === 'sync.qr' || op === 'sync.mr') return parseSyncReply(op, frame);
  if (op === 'sync.http') {
    return isBoundedString(frame['id'], MAX_ID_LENGTH) &&
      isSyncHttpReason(frame['reason'])
      ? {
          op: 'sync.http',
          id: frame['id'],
          reason: frame['reason'],
          ...(frame['reason'] === 'busy' && frame['rebind'] === true
            ? { rebind: true }
            : {}),
        }
      : null;
  }
  if (op === 'auth.revoked') return parseAuthRevoked(frame);
  if (op === 'grants.updated') {
    const { topics } = frame;
    if (topics !== null && !isTopicList(topics)) return null;
    return { op: 'grants.updated', topics, ...returning(frame) };
  }
  if (op === 'grants.retry') {
    return frame['rebind'] === true
      ? { op: 'grants.retry', rebind: true }
      : { op: 'grants.retry' };
  }
  return null;
}

function parseTopicClientFrame(
  op: unknown,
  frame: Record<string, unknown>
): ClientFrame | null {
  const topic = frame['topic'];
  if (typeof topic !== 'string') return null;
  if (op === 'sub' || op === 'unsub') return { op, topic };
  if (op === 'pub' && typeof frame['data'] === 'string') {
    return { op, topic, data: frame['data'] };
  }
  return null;
}

function parseTopicHubFrame(
  op: unknown,
  frame: Record<string, unknown>
): HubFrame | null {
  const topic = frame['topic'];
  if (typeof topic !== 'string') return null;
  if (op === 'suback') {
    const position = frame['position'];
    return typeof position === 'string'
      ? { op: 'suback', topic, position }
      : { op: 'suback', topic };
  }
  if (op === 'refused') return { op: 'refused', topic };
  if (op === 'msg' && typeof frame['data'] === 'string') {
    return { op: 'msg', topic, data: frame['data'] };
  }
  return null;
}

export function parseClientFrame(raw: string): ClientFrame | null {
  const frame = record(raw);
  if (frame === null) return null;
  const op = frame['op'];
  if (op === 'look') {
    return { op: 'look', patiently: frame['patiently'] === true };
  }
  if (isMuxOp(op)) return parseMuxClientFrame(op, frame);
  return parseTopicClientFrame(op, frame);
}

export function parseHubFrame(raw: string): HubFrame | null {
  const frame = record(raw);
  if (frame === null) return null;
  const op = frame['op'];
  if (op === 'grants') return parseAdmission(frame);
  if (op === 'seen') return parseSighting(frame);
  if (isMuxOp(op)) return parseMuxHubFrame(op, frame);
  return parseTopicHubFrame(op, frame);
}
