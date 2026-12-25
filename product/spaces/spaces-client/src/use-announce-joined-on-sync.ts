import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { markSpaceJoinAnnouncedMutation } from '@product/spaces-shared/mark-join-announced-mutation';
import { AnnounceMemberJoined } from '@product/spaces-shared/space-log-messages';
import { type Accessor, createEffect } from 'solid-js';
import { useSpaceOpenSession } from './use-open-space-session-ids';
import {
  useSpaceRoomDispatch,
  useSpaceRoomStatusField,
} from './use-space-room-selector';

function dispatchJoinAnnounce(
  dispatch: ReturnType<typeof useSpaceRoomDispatch>,
  memberId: string
): void {
  dispatch(AnnounceMemberJoined({ memberId }));
}

export function useAnnounceJoinedOnSync(spaceId: Accessor<string>): void {
  const dispatch = useSpaceRoomDispatch();
  const myId = useMyId();
  const synced = useSpaceRoomStatusField('isSynced');
  const session = useSpaceOpenSession(spaceId);
  const mutationClient = useMutationClient();
  const announcedSpaceRef: { current: string | null } = { current: null };
  const mutatingRef = { current: false };

  const persistThenAnnounce = (id: string): void => {
    if (mutatingRef.current) return;
    mutatingRef.current = true;
    void mutationClient
      .mutate(markSpaceJoinAnnouncedMutation, { spaceId: id })
      .then((result) => {
        if (!result.ok) return;
        if (announcedSpaceRef.current === id) return;
        announcedSpaceRef.current = id;
        dispatchJoinAnnounce(dispatch, myId());
      })
      .finally(() => {
        mutatingRef.current = false;
      });
  };

  createEffect(
    () => {
      const id = spaceId();
      const me = myId();
      if (!synced() || me.length === 0 || id.length === 0) return null;
      if (!session.isOpen()) return null;
      return { id, me, announced: session.joinAnnounced() };
    },
    (due) => {
      if (due === null || announcedSpaceRef.current === due.id) return;
      if (!due.announced) {
        persistThenAnnounce(due.id);
        return;
      }
      announcedSpaceRef.current = due.id;
      dispatchJoinAnnounce(dispatch, due.me);
    }
  );
}
