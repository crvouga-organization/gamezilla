import {
  idleMemberIds,
  nextIdleChangeAt,
  SpaceActivityAttr,
} from '@product/spaces-shared/space-activity';
import { createTimedValue } from '@platform/clock-client/solid';
import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { Accessor } from 'solid-js';
import {
  SPACE_ROOM_NAME,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from './use-space-room-selector';

export function useIdleMemberIds(): Accessor<ReadonlySet<string>> {
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const activity = useSpaceRoomSelector(SpaceActivityAttr.activity.from);
  const connected = useSpaceRoomStatusField('isConnected');
  const engine = useSyncEngine();
  return createTimedValue(
    (nowMs) =>
      idleMemberIds({
        roster: roster(),
        activity: activity(),
        connected: connected() && engine.status().online,
        nowMs,
      }),
    (_idle, nowMs) =>
      nextIdleChangeAt({
        roster: roster(),
        activity: activity(),
        connected: connected() && engine.status().online,
        nowMs,
      })
  );
}
