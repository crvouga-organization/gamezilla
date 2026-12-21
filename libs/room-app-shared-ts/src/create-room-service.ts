import { present } from '@pkgs/assert-root-shared-ts/present';
import { isPlainRecord, type Message } from '@pkgs/message-shared-ts/message';
import type {
  RoomAuthorityQueryOptions,
  RoomServicePort,
  RoomServiceReceipt,
} from '@pkgs/room-root-shared-ts/room-service';
import type { RoomError, RoomState } from '@pkgs/room-root-shared-ts/types';
import { ROOM_ERROR_TYPES } from '@pkgs/room-root-shared-ts/types';

const MAX_AUTHORITY_PROBE_WAVE = 6;
const ROOM_ERROR_TYPE_NAMES: readonly string[] = [...ROOM_ERROR_TYPES];

export type RoomAuthorityIndex = {
  queryOnline(topics: readonly string[]): Promise<readonly string[] | null>;
  markOffline(topic: string): Promise<void>;
};

function isRoomErrorValue(value: unknown): value is RoomError {
  if (!isPlainRecord(value)) return false;
  const type = value['type'];
  return typeof type === 'string' && ROOM_ERROR_TYPE_NAMES.includes(type);
}

function requireRoomState(value: unknown): RoomState {
  if (!isPlainRecord(value)) throw new TypeError('room state is not a record');
  return value;
}

function requireRoomServiceReceipt(value: unknown): RoomServiceReceipt {
  if (!isPlainRecord(value) || typeof value['ok'] !== 'boolean')
    throw new TypeError('room service receipt is malformed');
  if (value['ok']) return { ok: true, state: requireRoomState(value['state']) };
  if (!isRoomErrorValue(value['error']))
    throw new TypeError('room service refusal has no known error type');
  return { ok: false, error: value['error'] };
}

type RoomNamespace = {
  idFromName(topic: string): object;
  get(id: object): { fetch(request: Request): Promise<Response> };
};

type RoomServiceOptions = {
  readonly authorityIndex?: RoomAuthorityIndex | undefined;
};

export function createRoomService(
  namespace: RoomNamespace | undefined,
  options?: RoomServiceOptions
): RoomServicePort {
  return roomServiceClient((topic, request) => {
    if (namespace === undefined)
      throw new Error('Room service binding is missing');
    return namespace.get(namespace.idFromName(topic)).fetch(request);
  }, options);
}

function roomServiceRequest(topic: string, input: object): Request {
  const url = new URL('https://room-service/room-service');
  url.searchParams.set('topic', topic);
  url.searchParams.set(
    'module',
    present(topic.split(':')[0], "topic.split(':')[0]")
  );
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

type RoomCall = (topic: string, input: object) => Promise<Response>;

function disconnectWith(call: RoomCall): RoomServicePort['disconnect'] {
  return async (topic, identity) => {
    const response = await call(topic, { operation: 'disconnect', identity });
    await response.body?.cancel();
  };
}

function sendAndDisconnectWith(
  call: RoomCall
): RoomServicePort['sendAndDisconnect'] {
  const disconnect = disconnectWith(call);
  return async (topic, commandId, payload, identity) => {
    const response = await call(topic, {
      operation: 'send',
      commandId,
      payload,
      disconnect: identity,
    });
    const body: unknown = await response.json();
    const receipt = requireRoomServiceReceipt(body);
    if (!isPlainRecord(body) || body['disconnected'] !== true)
      await disconnect(topic, identity);
    return receipt;
  };
}

function chunkList<T>(
  items: readonly T[],
  size: number
): readonly (readonly T[])[] {
  const chunkSize = Math.max(1, size);
  return Array.from({ length: Math.ceil(items.length / chunkSize) }, (_, i) =>
    items.slice(i * chunkSize, (i + 1) * chunkSize)
  );
}

async function probeTopicsInWaves(args: {
  readonly topics: readonly string[];
  readonly limit?: number | undefined;
  readonly hasAuthority: (topic: string) => Promise<boolean>;
  readonly onStale?: (topic: string) => void;
}): Promise<ReadonlySet<string>> {
  const confirmed = new Set<string>();
  const target = args.limit;
  const waveSize =
    target === undefined
      ? MAX_AUTHORITY_PROBE_WAVE
      : Math.min(target, MAX_AUTHORITY_PROBE_WAVE);
  for (const batch of chunkList(args.topics, waveSize)) {
    if (target !== undefined && confirmed.size >= target) break;
    const needed =
      target === undefined ? batch : batch.slice(0, target - confirmed.size);
    const checks = await Promise.all(
      needed.map(async (topic) => ({
        topic,
        online: await args.hasAuthority(topic),
      }))
    );
    for (const entry of checks) {
      if (entry.online) confirmed.add(entry.topic);
      else args.onStale?.(entry.topic);
    }
  }
  return confirmed;
}

async function resolveOnlineAuthorities(args: {
  readonly topics: readonly string[];
  readonly options: RoomAuthorityQueryOptions | undefined;
  readonly authorityIndex: RoomAuthorityIndex | undefined;
  readonly hasAuthority: (topic: string) => Promise<boolean>;
}): Promise<ReadonlySet<string>> {
  const unique = [...new Set(args.topics.filter((topic) => topic.length > 0))];
  const limit = args.options?.limit;
  if (unique.length === 0 || (limit !== undefined && limit <= 0)) {
    return new Set();
  }
  const index = args.authorityIndex;
  if (index !== undefined) {
    const hubOnline = await index.queryOnline(unique);
    if (hubOnline !== null) {
      if (hubOnline.length === 0) return new Set();
      if (limit === undefined && hubOnline.length > MAX_AUTHORITY_PROBE_WAVE) {
        return new Set(hubOnline);
      }
      const stale: string[] = [];
      const verified = await probeTopicsInWaves({
        topics: hubOnline,
        limit,
        hasAuthority: args.hasAuthority,
        onStale: (topic) => stale.push(topic),
      });
      if (stale.length > 0) {
        await Promise.allSettled(
          stale.map((topic) => index.markOffline(topic))
        );
      }
      return verified;
    }
  }
  return probeTopicsInWaves({
    topics: unique,
    limit,
    hasAuthority: args.hasAuthority,
  });
}

function hasAuthorityWith(call: RoomCall): RoomServicePort['hasAuthority'] {
  return async (topic) => {
    const body: unknown = await (
      await call(topic, { operation: 'authority' })
    ).json();
    return isPlainRecord(body) && body['authority'] === true;
  };
}

export function roomServiceClient(
  deliver: (topic: string, request: Request) => Promise<Response>,
  options?: RoomServiceOptions
): RoomServicePort {
  const call: RoomCall = async (topic, input) => {
    const response = await deliver(topic, roomServiceRequest(topic, input));
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Room service refused ${response.status}`);
    }
    return response;
  };
  const hasAuthority = hasAuthorityWith(call);
  return {
    sendAndDisconnect: sendAndDisconnectWith(call),
    async setAvailability(topic, available) {
      const response = await call(topic, {
        operation: 'availability',
        available,
      });
      await response.body?.cancel();
    },
    async read(topic): Promise<RoomState> {
      const body: unknown = await (
        await call(topic, { operation: 'read' })
      ).json();
      return requireRoomState(body);
    },
    hasAuthority,
    onlineAuthorities: (topics, queryOptions) =>
      resolveOnlineAuthorities({
        topics,
        options: queryOptions,
        authorityIndex: options?.authorityIndex,
        hasAuthority,
      }),
    async send(topic, commandId, payload: Message) {
      const response = await call(topic, {
        operation: 'send',
        commandId,
        payload,
      });
      const body: unknown = await response.json();
      return requireRoomServiceReceipt(body);
    },
    async eraseIdentity(topic, identity, replacement) {
      const response = await call(topic, {
        operation: 'erase',
        identity,
        replacement,
      });
      await response.body?.cancel();
    },
    disconnect: disconnectWith(call),
  };
}
