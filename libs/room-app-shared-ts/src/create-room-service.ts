import { present } from '@pkgs/assert-root-shared-ts/present';
import { isPlainRecord, type Message } from '@pkgs/message-shared-ts/message';
import type {
  RoomServicePort,
  RoomServiceReceipt,
} from '@pkgs/room-root-shared-ts/room-service';
import type { RoomError, RoomState } from '@pkgs/room-root-shared-ts/types';
import { ROOM_ERROR_TYPES } from '@pkgs/room-root-shared-ts/types';
import {
  type AuthorityIndexNamespace,
  type AuthorityIndexQueryResponse,
  authorityIndexRequest,
  parseAuthorityIndexQueryResponse,
  ROOM_AUTHORITY_INDEX_TOPIC,
} from './authority-index';

const ROOM_ERROR_TYPE_NAMES: readonly string[] = [...ROOM_ERROR_TYPES];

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

function indexStub(namespace: AuthorityIndexNamespace) {
  return namespace.get(namespace.idFromName(ROOM_AUTHORITY_INDEX_TOPIC));
}

async function queryRoomAuthorityIndex(
  namespace: AuthorityIndexNamespace,
  topics: readonly string[]
): Promise<AuthorityIndexQueryResponse | null> {
  try {
    const response = await indexStub(namespace).fetch(
      authorityIndexRequest({ operation: 'query', topics })
    );
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const body: unknown = await response.json().catch(() => null);
    return parseAuthorityIndexQueryResponse(body);
  } catch {
    return null;
  }
}

export async function notifyRoomAuthority(
  namespace: AuthorityIndexNamespace | undefined,
  topic: string,
  online: boolean
): Promise<boolean> {
  if (
    namespace === undefined ||
    topic.length === 0 ||
    topic === ROOM_AUTHORITY_INDEX_TOPIC
  ) {
    return false;
  }
  try {
    const response = await indexStub(namespace).fetch(
      authorityIndexRequest({ operation: 'set', topic, online })
    );
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

async function seedRoomAuthorityIndex(
  namespace: AuthorityIndexNamespace,
  active: readonly string[]
): Promise<boolean> {
  try {
    const response = await indexStub(namespace).fetch(
      authorityIndexRequest({ operation: 'seed', active })
    );
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

async function probeAuthorities(
  hasAuthority: (topic: string) => Promise<boolean>,
  topics: readonly string[]
): Promise<{ readonly online: Set<string>; readonly offline: string[] }> {
  const results = await Promise.all(
    topics.map(async (topic) => ({ topic, online: await hasAuthority(topic) }))
  );
  const online = new Set<string>();
  const offline: string[] = [];
  for (const entry of results) {
    if (entry.online) online.add(entry.topic);
    else offline.push(entry.topic);
  }
  return { online, offline };
}

async function resolveIndexedAuthorities(
  namespace: RoomNamespace | undefined,
  hasAuthority: (topic: string) => Promise<boolean>,
  topics: readonly string[]
): Promise<ReadonlySet<string>> {
  const unique = [...new Set(topics.filter((topic) => topic.length > 0))];
  if (unique.length === 0) return new Set();
  if (namespace === undefined)
    throw new Error('Room service binding is missing');
  const indexed = await queryRoomAuthorityIndex(namespace, unique);
  if (indexed === null) {
    return (await probeAuthorities(hasAuthority, unique)).online;
  }
  if (!indexed.initialized) {
    const probed = await probeAuthorities(hasAuthority, unique);
    await seedRoomAuthorityIndex(namespace, [...probed.online]);
    return probed.online;
  }
  if (indexed.active.length === 0) return new Set();
  const verified = await probeAuthorities(hasAuthority, indexed.active);
  if (verified.offline.length > 0) {
    await Promise.all(
      verified.offline.map((topic) =>
        notifyRoomAuthority(namespace, topic, false)
      )
    );
  }
  return verified.online;
}

export function createRoomService(
  namespace: RoomNamespace | undefined
): RoomServicePort {
  const base = roomServiceClient((topic, request) => {
    if (namespace === undefined)
      throw new Error('Room service binding is missing');
    return namespace.get(namespace.idFromName(topic)).fetch(request);
  });
  return {
    ...base,
    hasAuthorities: (topics) =>
      resolveIndexedAuthorities(namespace, base.hasAuthority, topics),
  };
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

export function roomServiceClient(
  deliver: (topic: string, request: Request) => Promise<Response>
): RoomServicePort {
  const call = async (topic: string, input: object): Promise<Response> => {
    const response = await deliver(topic, roomServiceRequest(topic, input));
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Room service refused ${response.status}`);
    }
    return response;
  };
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
    async hasAuthority(topic): Promise<boolean> {
      const body: unknown = await (
        await call(topic, { operation: 'authority' })
      ).json();
      return isPlainRecord(body) && body['authority'] === true;
    },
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
