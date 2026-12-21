import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';

const DEFAULT_FALSE_TTL_MS = 2_000;
const DEFAULT_TRUE_TTL_MS = 1_000;
const DEFAULT_MAX_ENTRIES = 512;

type AuthorityEntry = {
  readonly value: boolean;
  readonly expiresAt: number;
};

export type CachedRoomAuthorityOptions = {
  readonly now: () => number;
  readonly falseTtlMs?: number;
  readonly trueTtlMs?: number;
  readonly maxEntries?: number;
};

export type CachedRoomAuthority = {
  readonly rooms: RoomServicePort;
  readonly invalidate: (topic: string) => void;
};

type CacheState = {
  readonly now: () => number;
  readonly falseTtlMs: number;
  readonly trueTtlMs: number;
  readonly maxEntries: number;
  readonly entries: Map<string, AuthorityEntry>;
  readonly inFlight: Map<string, Promise<boolean>>;
  readonly generation: Map<string, number>;
};

function rememberEntry(
  state: CacheState,
  topic: string,
  entry: AuthorityEntry
): void {
  const { entries, maxEntries } = state;
  if (entries.has(topic)) entries.delete(topic);
  else if (entries.size >= maxEntries) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(topic, entry);
}

function invalidateTopic(state: CacheState, topic: string): void {
  state.entries.delete(topic);
  state.generation.set(topic, (state.generation.get(topic) ?? 0) + 1);
}

function lookupAuthority(
  base: RoomServicePort,
  state: CacheState,
  topic: string
): Promise<boolean> {
  const cached = state.entries.get(topic);
  if (cached !== undefined && cached.expiresAt > state.now()) {
    return Promise.resolve(cached.value);
  }
  if (cached !== undefined) state.entries.delete(topic);
  const pending = state.inFlight.get(topic);
  if (pending !== undefined) return pending;

  const gen = state.generation.get(topic) ?? 0;
  const probe = base
    .hasAuthority(topic)
    .then((value) => {
      if ((state.generation.get(topic) ?? 0) === gen) {
        const ttl = value ? state.trueTtlMs : state.falseTtlMs;
        if (ttl > 0) {
          rememberEntry(state, topic, { value, expiresAt: state.now() + ttl });
        }
      }
      return value;
    })
    .finally(() => {
      if (state.inFlight.get(topic) === probe) state.inFlight.delete(topic);
    });
  state.inFlight.set(topic, probe);
  return probe;
}

async function withInvalidation<T>(
  state: CacheState,
  topic: string,
  work: () => Promise<T>
): Promise<T> {
  invalidateTopic(state, topic);
  try {
    return await work();
  } finally {
    invalidateTopic(state, topic);
  }
}

export function createCachedRoomAuthority(
  base: RoomServicePort,
  options: CachedRoomAuthorityOptions
): CachedRoomAuthority {
  const state: CacheState = {
    now: options.now,
    falseTtlMs: options.falseTtlMs ?? DEFAULT_FALSE_TTL_MS,
    trueTtlMs: options.trueTtlMs ?? DEFAULT_TRUE_TTL_MS,
    maxEntries: options.maxEntries ?? DEFAULT_MAX_ENTRIES,
    entries: new Map(),
    inFlight: new Map(),
    generation: new Map(),
  };

  const rooms: RoomServicePort = {
    read: (topic) => base.read(topic),
    hasAuthority: (topic) => lookupAuthority(base, state, topic),
    send: (topic, commandId, payload) => base.send(topic, commandId, payload),
    eraseIdentity: (topic, identity, replacement) =>
      base.eraseIdentity(topic, identity, replacement),
    setAvailability: (topic, available) =>
      withInvalidation(state, topic, () =>
        base.setAvailability(topic, available)
      ),
    disconnect: (topic, identity) =>
      withInvalidation(state, topic, () => base.disconnect(topic, identity)),
    sendAndDisconnect: (topic, commandId, payload, identity) =>
      withInvalidation(state, topic, () =>
        base.sendAndDisconnect(topic, commandId, payload, identity)
      ),
  };

  return {
    rooms,
    invalidate: (topic) => invalidateTopic(state, topic),
  };
}
