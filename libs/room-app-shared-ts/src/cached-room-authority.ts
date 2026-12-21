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

function rememberEntry(
  entries: Map<string, AuthorityEntry>,
  topic: string,
  entry: AuthorityEntry,
  maxEntries: number
): void {
  if (entries.has(topic)) entries.delete(topic);
  else if (entries.size >= maxEntries) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(topic, entry);
}

export function createCachedRoomAuthority(
  base: RoomServicePort,
  options: CachedRoomAuthorityOptions
): CachedRoomAuthority {
  const falseTtlMs = options.falseTtlMs ?? DEFAULT_FALSE_TTL_MS;
  const trueTtlMs = options.trueTtlMs ?? DEFAULT_TRUE_TTL_MS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const entries = new Map<string, AuthorityEntry>();
  const inFlight = new Map<string, Promise<boolean>>();
  const generation = new Map<string, number>();

  const bumpGeneration = (topic: string): number => {
    const next = (generation.get(topic) ?? 0) + 1;
    generation.set(topic, next);
    return next;
  };

  const invalidate = (topic: string): void => {
    entries.delete(topic);
    bumpGeneration(topic);
  };

  const lookupAuthority = (topic: string): Promise<boolean> => {
    const now = options.now();
    const cached = entries.get(topic);
    if (cached !== undefined && cached.expiresAt > now) {
      return Promise.resolve(cached.value);
    }
    if (cached !== undefined) entries.delete(topic);
    const pending = inFlight.get(topic);
    if (pending !== undefined) return pending;

    const gen = generation.get(topic) ?? 0;
    const probe = base
      .hasAuthority(topic)
      .then((value) => {
        if ((generation.get(topic) ?? 0) === gen) {
          const ttl = value ? trueTtlMs : falseTtlMs;
          if (ttl > 0) {
            rememberEntry(
              entries,
              topic,
              { value, expiresAt: options.now() + ttl },
              maxEntries
            );
          }
        }
        return value;
      })
      .finally(() => {
        if (inFlight.get(topic) === probe) inFlight.delete(topic);
      });
    inFlight.set(topic, probe);
    return probe;
  };

  const rooms: RoomServicePort = {
    read: (topic) => base.read(topic),
    hasAuthority: lookupAuthority,
    send: (topic, commandId, payload) => base.send(topic, commandId, payload),
    eraseIdentity: (topic, identity, replacement) =>
      base.eraseIdentity(topic, identity, replacement),
    setAvailability: async (topic, available) => {
      invalidate(topic);
      try {
        await base.setAvailability(topic, available);
      } finally {
        invalidate(topic);
      }
    },
    disconnect: async (topic, identity) => {
      invalidate(topic);
      try {
        await base.disconnect(topic, identity);
      } finally {
        invalidate(topic);
      }
    },
    sendAndDisconnect: async (topic, commandId, payload, identity) => {
      invalidate(topic);
      try {
        return await base.sendAndDisconnect(
          topic,
          commandId,
          payload,
          identity
        );
      } finally {
        invalidate(topic);
      }
    },
  };

  return { rooms, invalidate };
}
