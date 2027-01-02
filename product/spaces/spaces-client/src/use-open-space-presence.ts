import { createTimedValue } from '@platform/clock-client/solid';
import type { RoomActor } from '@platform/room-shared/types';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  idleMemberIds,
  nextIdleChangeAt,
  SpaceActivityAttr,
} from '@product/spaces-shared/space-activity';
import { type Accessor, createMemo } from 'solid-js';
import {
  type OpenSpacePeople,
  useOpenSpaceRoom,
  useSpaceSnapshotFacts,
} from './use-open-space-people';
import { useOwnSpaceActivity } from './use-own-space-activity';

export type OpenSpacePresence = OpenSpacePeople & {
  readonly roster: Accessor<readonly RoomActor[]>;
  readonly idle: Accessor<ReadonlySet<string>>;
  readonly ownActivity: Accessor<string>;
  readonly ownIdle: Accessor<boolean>;
  readonly online: Accessor<boolean>;
};

export function useOpenSpacePresence(
  spaceId: Accessor<string>
): OpenSpacePresence {
  const { entry, roster, snapshot, live, people, online, isLoading } =
    useOpenSpaceRoom(spaceId);
  const myId = useMyId();
  const facts = useSpaceSnapshotFacts(snapshot, roster, entry);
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
  return {
    people,
    live,
    ...facts,
    isLoading,
    roster,
    idle,
    ownActivity,
    ownIdle,
    online,
  };
}
