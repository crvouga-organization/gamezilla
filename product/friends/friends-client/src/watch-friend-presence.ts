type Presence = 'offline' | 'already-live' | 'online';
export type FriendPresence = ReadonlyMap<string, Presence>;

export type PresenceChange = 'online' | 'offline' | null;

export type PresenceReading = {
  readonly connected: boolean;
  readonly presence: FriendPresence | undefined;
};

export type PresenceWatch = {
  readonly known: FriendPresence | undefined;
  readonly change: PresenceChange;
};

export function friendPresence(
  friendIds: readonly string[],
  live: ReadonlyMap<string, { readonly since: string }>,
  openedAtMs: number
): FriendPresence {
  const presence = new Map<string, Presence>();
  // The cached list can answer before the live socket catches up with spaces.
  // Keep earlier arrivals in the baseline so a later departure is still heard.
  for (const id of friendIds) {
    const space = live.get(id);
    if (!space) presence.set(id, 'offline');
    else if (Date.parse(space.since) > openedAtMs) presence.set(id, 'online');
    else presence.set(id, 'already-live');
  }
  return presence;
}

export function presenceChange(
  before: FriendPresence,
  after: FriendPresence
): PresenceChange {
  let offline = false;
  for (const [id, previous] of before) {
    const current = after.get(id);
    if (current === 'online' && previous === 'offline') return 'online';
    offline ||= current === 'offline' && previous !== 'offline';
  }
  return offline ? 'offline' : null;
}

export function watchFriendPresence(
  known: FriendPresence | undefined,
  reading: PresenceReading
): PresenceWatch {
  if (!reading.connected) return { known: undefined, change: null };
  if (reading.presence === undefined) return { known, change: null };
  if (known === undefined) return { known: reading.presence, change: null };
  return {
    known: reading.presence,
    change: presenceChange(known, reading.presence),
  };
}
