import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';

const DEFAULT_CACHE_TTL_MS = 2_500;
const DEFAULT_MAX_ENTRIES = 2_048;

type CachedAuthority = {
  readonly authority: boolean;
  readonly expiresAt: number;
};

type CachedRoomAuthorityOptions = {
  readonly now: () => number;
  readonly ttlMs?: number | undefined;
  readonly maxEntries?: number | undefined;
};

type AuthorityCacheState = {
  readonly cache: Map<string, CachedAuthority>;
  readonly inFlight: Map<string, Promise<boolean>>;
  readonly now: () => number;
  readonly ttlMs: number;
  readonly maxEntries: number;
};

function writeCachedAuthority(
  state: AuthorityCacheState,
  topic: string,
  authority: boolean
): void {
  if (state.ttlMs === 0) return;
  if (state.cache.has(topic)) state.cache.delete(topic);
  else if (state.cache.size >= state.maxEntries) {
    const oldest = state.cache.keys().next().value;
    if (oldest !== undefined) state.cache.delete(oldest);
  }
  state.cache.set(topic, { authority, expiresAt: state.now() + state.ttlMs });
}

function invalidateTopic(state: AuthorityCacheState, topic: string): void {
  state.cache.delete(topic);
  state.inFlight.delete(topic);
}

function readAuthorityCached(
  state: AuthorityCacheState,
  rooms: RoomServicePort,
  topic: string
): Promise<boolean> {
  const cached = state.cache.get(topic);
  if (cached !== undefined) {
    if (state.now() < cached.expiresAt)
      return Promise.resolve(cached.authority);
    state.cache.delete(topic);
  }
  const existing = state.inFlight.get(topic);
  if (existing !== undefined) return existing;
  const pending = rooms
    .hasAuthority(topic)
    .then((authority) => {
      if (state.inFlight.get(topic) === pending) {
        state.inFlight.delete(topic);
        writeCachedAuthority(state, topic, authority);
      }
      return authority;
    })
    .finally(() => {
      if (state.inFlight.get(topic) === pending) state.inFlight.delete(topic);
    });
  state.inFlight.set(topic, pending);
  return pending;
}

async function withInvalidation<T>(
  state: AuthorityCacheState,
  topic: string,
  run: () => Promise<T>
): Promise<T> {
  invalidateTopic(state, topic);
  try {
    return await run();
  } finally {
    invalidateTopic(state, topic);
  }
}

export function withCachedRoomAuthority(
  rooms: RoomServicePort,
  options: CachedRoomAuthorityOptions
): RoomServicePort {
  const state: AuthorityCacheState = {
    cache: new Map<string, CachedAuthority>(),
    inFlight: new Map<string, Promise<boolean>>(),
    now: options.now,
    ttlMs: Math.max(0, options.ttlMs ?? DEFAULT_CACHE_TTL_MS),
    maxEntries: Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES),
  };
  return {
    read: (topic) => rooms.read(topic),
    send: (topic, commandId, payload) => rooms.send(topic, commandId, payload),
    eraseIdentity: (topic, identity, replacement) =>
      rooms.eraseIdentity(topic, identity, replacement),
    setAvailability: (topic, available) =>
      withInvalidation(state, topic, () =>
        rooms.setAvailability(topic, available)
      ),
    disconnect: (topic, identity) =>
      withInvalidation(state, topic, () => rooms.disconnect(topic, identity)),
    sendAndDisconnect: (topic, commandId, payload, identity) =>
      withInvalidation(state, topic, () =>
        rooms.sendAndDisconnect(topic, commandId, payload, identity)
      ),
    hasAuthority: (topic) => readAuthorityCached(state, rooms, topic),
  };
}
