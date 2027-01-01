type Presence = 'offline' | 'already-live' | 'online';
export type FriendPresence = ReadonlyMap<string, Presence>;
type KnownPresence = ReadonlyMap<string, Presence | 'departed'>;

export type PresenceChange = 'online' | 'offline' | null;

export type PresenceReading = {
  readonly connected: boolean;
  readonly presence: FriendPresence | undefined;
};

export type PresenceWatch = {
  readonly known: KnownPresence | undefined;
  readonly change: PresenceChange;
};

export function friendPresence(
  friendIds: readonly string[],
  live: ReadonlyMap<string, { readonly since: string }>,
  openedAtMs: number
): FriendPresence {
  const presence = new Map<string, Presence>();
  for (const id of friendIds) {
    const space = live.get(id);
    if (!space) presence.set(id, 'offline');
    else if (Date.parse(space.since) > openedAtMs) presence.set(id, 'online');
    else presence.set(id, 'already-live');
  }
  return presence;
}

export function presenceChange(
  before: KnownPresence,
  after: FriendPresence
): PresenceChange {
  let offline = false;
  for (const [id, previous] of before) {
    const current = after.get(id);
    if (current === undefined) continue;
    if (previous === 'departed' && current !== 'offline') return 'online';
    if (current === 'online' && previous === 'offline') return 'online';
    offline ||=
      current === 'offline' &&
      (previous === 'online' || previous === 'already-live');
  }
  return offline ? 'offline' : null;
}

export function watchFriendPresence(
  known: KnownPresence | undefined,
  reading: PresenceReading
): PresenceWatch {
  if (!reading.connected) return { known: undefined, change: null };
  if (reading.presence === undefined) return { known, change: null };
  if (known === undefined) return { known: reading.presence, change: null };
  const next = new Map<string, Presence | 'departed'>(reading.presence);
  for (const [id, previous] of known) {
    if (previous !== 'offline' && next.get(id) === 'offline')
      next.set(id, 'departed');
  }
  return {
    known: next,
    change: presenceChange(known, reading.presence),
  };
}
