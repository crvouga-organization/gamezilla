import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { isPlainRecord, type Message } from '@pkgs/message-shared-ts/message';
import type {
  RoomAuthorityQueryOptions,
  RoomServicePort,
  RoomServiceReceipt,
} from '@pkgs/room-root-shared-ts/room-service';
import type { RoomError, RoomState } from '@pkgs/room-root-shared-ts/types';
import { ROOM_ERROR_TYPES } from '@pkgs/room-root-shared-ts/types';
import { withCachedRoomAuthority } from './cached-room-authority';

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
  readonly authorityTimeoutMs?: number | undefined;
  readonly authorityCacheTtlMs?: number | undefined;
  readonly now?: (() => number) | undefined;
  readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'> | undefined;
  readonly observeAuthority?:
    | ((work: () => Promise<boolean>) => Promise<boolean>)
    | undefined;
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

function roomServiceRequest(
  topic: string,
  input: object,
  signal?: AbortSignal
): Request {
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
    ...(signal === undefined ? {} : { signal }),
  });
}

type RoomCall = (
  topic: string,
  input: object,
  signal?: AbortSignal
) => Promise<Response>;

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

async function readAuthorityResponse(response: Response): Promise<boolean> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Room service refused ${response.status}`);
  }
  const body: unknown = await response.json();
  return isPlainRecord(body) && body['authority'] === true;
}

function hasAuthorityWithTimeout(
  deliver: (topic: string, request: Request) => Promise<Response>,
  timeoutMs: number,
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>
): RoomServicePort['hasAuthority'] {
  return (topic) =>
    new Promise<boolean>((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;
      const timer = timers.setTimeout(() => {
        settled = true;
        controller.abort();
        resolve(false);
      }, timeoutMs);
      const finish = (outcome: () => void): void => {
        if (settled) return;
        settled = true;
        timers.clearTimeout(timer);
        outcome();
      };
      deliver(
        topic,
        roomServiceRequest(topic, { operation: 'authority' }, controller.signal)
      ).then(
        async (response) => {
          if (settled) {
            await response.body?.cancel().catch(() => undefined);
            return;
          }
          try {
            const authority = await readAuthorityResponse(response);
            finish(() => resolve(authority));
          } catch (error) {
            finish(() =>
              reject(
                error instanceof Error
                  ? error
                  : new Error('authority check failed', { cause: error })
              )
            );
          }
        },
        (error: unknown) => {
          finish(() =>
            reject(
              error instanceof Error
                ? error
                : new Error('authority check failed', { cause: error })
            )
          );
        }
      );
    });
}

function authorityChecker(
  deliver: (topic: string, request: Request) => Promise<Response>,
  call: RoomCall,
  options?: RoomServiceOptions
): RoomServicePort['hasAuthority'] {
  const timeoutMs = options?.authorityTimeoutMs;
  const timers = options?.timers;
  const base: RoomServicePort['hasAuthority'] =
    timeoutMs !== undefined && timeoutMs > 0 && timers !== undefined
      ? hasAuthorityWithTimeout(deliver, timeoutMs, timers)
      : async (topic) => {
          const body: unknown = await (
            await call(topic, { operation: 'authority' })
          ).json();
          return isPlainRecord(body) && body['authority'] === true;
        };
  const observe = options?.observeAuthority;
  return observe === undefined ? base : (topic) => observe(() => base(topic));
}

function chunkList<T>(
  items: readonly T[],
  size: number
): readonly (readonly T[])[] {
  const chunkSize = Math.max(1, size);
  const count = Math.ceil(items.length / chunkSize);
  const chunks: (readonly T[])[] = [];
  for (let i = 0; i < count; i += 1) {
    chunks.push(items.slice(i * chunkSize, (i + 1) * chunkSize));
  }
  return chunks;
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

function makeRoomCall(
  deliver: (topic: string, request: Request) => Promise<Response>
): RoomCall {
  return async (topic, input, signal): Promise<Response> => {
    const response = await deliver(
      topic,
      roomServiceRequest(topic, input, signal)
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Room service refused ${response.status}`);
    }
    return response;
  };
}

export function roomServiceClient(
  deliver: (topic: string, request: Request) => Promise<Response>,
  options?: RoomServiceOptions
): RoomServicePort {
  const call = makeRoomCall(deliver);
  const rawClient: RoomServicePort = {
    sendAndDisconnect: sendAndDisconnectWith(call),
    async setAvailability(topic, available) {
      await (
        await call(topic, { operation: 'availability', available })
      ).body?.cancel();
    },
    async read(topic): Promise<RoomState> {
      return requireRoomState(
        await (await call(topic, { operation: 'read' })).json()
      );
    },
    hasAuthority: authorityChecker(deliver, call, options),
    async send(topic, commandId, payload: Message) {
      const response = await call(topic, {
        operation: 'send',
        commandId,
        payload,
      });
      return requireRoomServiceReceipt(await response.json());
    },
    async eraseIdentity(topic, identity, replacement) {
      await (
        await call(topic, { operation: 'erase', identity, replacement })
      ).body?.cancel();
    },
    disconnect: disconnectWith(call),
  };
  const ttlMs = options?.authorityCacheTtlMs;
  const service =
    ttlMs !== undefined && ttlMs > 0 && options?.now !== undefined
      ? withCachedRoomAuthority(rawClient, { now: options.now, ttlMs })
      : rawClient;
  return {
    ...service,
    onlineAuthorities: (topics, queryOptions) =>
      resolveOnlineAuthorities({
        topics,
        options: queryOptions,
        authorityIndex: options?.authorityIndex,
        hasAuthority: service.hasAuthority,
      }),
  };
}
