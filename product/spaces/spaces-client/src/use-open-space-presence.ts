import { createTimedValue } from '@platform/clock-client/solid';
import {
  createRoomRoster,
  createRoomSnapshot,
  createRoomStatus,
} from '@platform/room-client/room-signals';
import type { RoomActor } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  idleMemberIds,
  nextIdleChangeAt,
  SpaceActivityAttr,
} from '@product/spaces-shared/space-activity';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { type Accessor, createMemo } from 'solid-js';
import { useRosterThroughDrops } from './ids-through-drops';
import { type PresencePerson, presencePeople } from './presence-people';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
import { useOwnSpaceActivity } from './use-own-space-activity';

export type OpenSpacePeople = {
  readonly people: Accessor<readonly PresencePerson[]>;
  readonly live: Accessor<boolean>;
  readonly selectedGameId: Accessor<string | null>;
  readonly isLoading: Accessor<boolean>;
};

export type OpenSpacePresence = OpenSpacePeople & {
  readonly roster: Accessor<readonly RoomActor[]>;
  readonly idle: Accessor<ReadonlySet<string>>;
  readonly ownActivity: Accessor<string>;
  readonly ownIdle: Accessor<boolean>;
  readonly online: Accessor<boolean>;
};

function useOpenSpaceRoom(spaceId: Accessor<string>) {
  const entry = useSpaceOpenRoomEntry(spaceId);
  const room = () => entry()?.room ?? null;
  const status = createRoomStatus(room);
  const snapshot = createRoomSnapshot(room);
  const myId = useMyId();
  const engine = useSyncEngine();
  const host = createQuery(
    () => sql<{ readonly host_member_id: string | null }>`
      SELECT host_member_id FROM spaces
      WHERE id = ${spaceId()} AND deleted_at IS NULL
      LIMIT 1
    `
  );
  const online = (): boolean => engine.status().online;
  const live = createMemo(
    () => status().isConnected && status().isSynced && online()
  );
  const hostId = createMemo(() =>
    host.isLoading() ? null : (host.rows()[0]?.host_member_id ?? null)
  );
  const seats = createMemo(() => SpaceMembersRoomAttr.seats.from(snapshot()));
  const roster = useRosterThroughDrops({
    roster: createRoomRoster(room),
    seats,
    hostId,
    live,
  });
  const people = createMemo(() =>
    presencePeople({
      roster: roster(),
      hostId: hostId(),
      seated: new Set(Object.keys(seats())),
      connected: live(),
      selfId: myId(),
      selfClientId: entry()?.clientId ?? null,
    })
  );
  return {
    entry,
    roster,
    snapshot,
    live,
    people,
    online,
    isLoading: host.isLoading,
  };
}

const SELECTED_GAME_KEY = 'games/selected';

function readSelectedGameId(state: object): string | null {
  const value: unknown = Object.getOwnPropertyDescriptor(
    state,
    SELECTED_GAME_KEY
  )?.value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function useOpenSpacePeople(spaceId: Accessor<string>): OpenSpacePeople {
  const { people, snapshot, live, isLoading } = useOpenSpaceRoom(spaceId);
  const selectedGameId = createMemo(() => readSelectedGameId(snapshot()));
  return { people, live, selectedGameId, isLoading };
}

export function useOpenSpacePresence(
  spaceId: Accessor<string>
): OpenSpacePresence {
  const { entry, roster, snapshot, live, people, online, isLoading } =
    useOpenSpaceRoom(spaceId);
  const myId = useMyId();
  const activity = createMemo(() =>
    SpaceActivityAttr.activity.from(snapshot())
  );
  const own = useOwnSpaceActivity(() => entry()?.clientId, activity, online);
  const observedActivity = createMemo(() => {
    const id = entry()?.clientId;
    const at = own.at();
    return id === undefined || at === undefined
      ? activity()
      : { ...activity(), [id]: at };
  });
  const idle = createTimedValue(
    (nowMs) =>
      idleMemberIds({
        roster: roster(),
        activity: observedActivity(),
        connected: live(),
        nowMs,
      }),
    (_value, nowMs) =>
      nextIdleChangeAt({
        roster: roster(),
        activity: observedActivity(),
        connected: live(),
        nowMs,
      })
  );
  const ownActivity = () => (own.at() === undefined ? '' : String(own.at()));
  const ownIdle = () =>
    roster().some((actor) => actor.id === myId())
      ? idle().has(myId())
      : own.idle();
  const selectedGameId = createMemo(() => readSelectedGameId(snapshot()));
  return {
    people,
    live,
    selectedGameId,
    isLoading,
    roster,
    idle,
    ownActivity,
    ownIdle,
    online,
  };
}
