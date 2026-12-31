import { createSteadyEffect } from '@platform/clock-client/steady';
import { useMyId } from '@product/auth-client/use-current-user';
import { AnnounceMemberJoined } from '@product/spaces-shared/space-log-messages';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import type { Accessor } from 'solid-js';
import { useSpaceOpenSession } from './use-open-space-session-ids';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from './use-space-room-selector';

export function useAnnounceJoinedOnSync(spaceId: Accessor<string>): void {
  const dispatch = useSpaceRoomDispatch();
  const myId = useMyId();
  const synced = useSpaceRoomStatusField('isSynced');
  const arrived = useSpaceRoomSelector(SpaceMembersRoomAttr.arrived.from);
  const session = useSpaceOpenSession(spaceId);
  const announced: { current: string | null } = { current: null };

  createSteadyEffect(
    () => {
      const id = spaceId();
      const me = myId();
      if (!synced() || me.length === 0 || id.length === 0) return null;
      if (!session.isOpen() || arrived()[me] === true) return null;
      return { id, me };
    },
    (due) => {
      if (due === null || announced.current === due.id) return;
      announced.current = due.id;
      dispatch(AnnounceMemberJoined({ memberId: due.me }));
    }
  );
}
