import { createSteadyEffect } from '@platform/clock-client/steady';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { useMyId } from '@product/auth-client/use-current-user';
import { isViewerSpaceHost } from '@product/spaces-shared/resolve-space-presence';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { useSpaceModuleReady } from './space-module-context';
import {
  useSpaceOpenRooms,
  useSpaceOpenRoomsRegistry,
} from './space-open-rooms-store';
import { SpaceField, useSpaceColumns } from './use-space-column';
import { useSpaceJoinSnapshot } from './use-space-join-snapshot';
import type { SpaceRoomUiState } from './use-space-room';
import { useSpaceRoom } from './use-space-room';

function SpaceOpenRoomSlot(props: {
  readonly spaceId: string;
  readonly admitted: boolean;
}): null {
  const setEntry = useSpaceOpenRoomsRegistry();
  const state: SpaceRoomUiState = useSpaceRoom(() => props.spaceId);

  createSteadyEffect(
    () => ({
      spaceId: props.spaceId,
      room: state.room,
      admitted: props.admitted,
      clientId: state.clientId,
    }),
    (now) => {
      const room = now.room;
      setEntry(
        now.spaceId,
        room === null
          ? null
          : {
              room,
              admitted: now.admitted,
              clientId: now.clientId,
              isCurrent: () => state.roomIsCurrent(room),
            }
      );
      return () => setEntry(now.spaceId, null);
    }
  );

  return null;
}

type SpaceRoomCandidateProps = {
  readonly spaceId: string;
  readonly isOpen: boolean;
};
type Standing = 'not-read-yet' | 'looking' | 'admitted';

function useMyStanding(props: SpaceRoomCandidateProps): Accessor<Standing> {
  const myId = useMyId();
  const space = useSpaceColumns(() => props.spaceId);
  const hostMemberId = space.column(SpaceField.hostMemberId);
  const hostAccountId = space.column(SpaceField.hostAccountId);
  const stoppedAt = space.column(SpaceField.stoppedAt);
  const feedback = useMutationFeedback('joinSpace', () => ({
    spaceId: props.spaceId,
  }));
  const hostsSpace = () =>
    isViewerSpaceHost(
      {
        host_member_id: hostMemberId(),
        host_account_id: hostAccountId(),
        stopped_at: stoppedAt(),
      },
      myId()
    );
  return createMemo<Standing>(() => {
    if (!props.isOpen) return 'looking';
    const join = feedback();
    if (hostsSpace() || join === null || join?.status === 'confirmed')
      return 'admitted';
    return join === undefined || space.isLoading() ? 'not-read-yet' : 'looking';
  });
}

export function SpaceRoomCandidate(
  props: SpaceRoomCandidateProps
): JSX.Element {
  const rooms = useSpaceOpenRooms();
  const standing = useMyStanding(props);
  const preview = useSpaceJoinSnapshot(
    () => props.spaceId,
    () => false
  );
  const moduleReady = useSpaceModuleReady();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const needsRoom = createMemo(
    () =>
      props.isOpen ||
      (rooms.viewingIds().has(props.spaceId) && preview().status === 'live')
  );
  createSteadyEffect(
    () => ({
      pending: needsRoom() && !moduleReady(),
      viewing: rooms.viewingIds().has(props.spaceId),
    }),
    ({ pending }) => {
      if (pending) ensureGamesLoaded();
    }
  );
  return (
    <Show when={moduleReady() && needsRoom() && standing() !== 'not-read-yet'}>
      <Show
        when={standing() === 'admitted'}
        fallback={
          <SpaceOpenRoomSlot spaceId={props.spaceId} admitted={false} />
        }
      >
        <SpaceOpenRoomSlot spaceId={props.spaceId} admitted />
      </Show>
    </Show>
  );
}
