import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, Show } from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { useSpacePresence } from './public-use-space-presence';
import { useSpaceModuleReady } from './space-module-context';
import {
  useSpaceOpenRooms,
  useSpaceOpenRoomsRegistry,
} from './space-open-rooms-store';
import { useSpaceJoinSnapshot } from './use-space-join-snapshot';
import type { SpaceRoomUiState } from './use-space-room';
import { useSpaceRoom } from './use-space-room';

function SpaceOpenRoomSlot(props: {
  readonly spaceId: string;
  readonly admitted: boolean;
}): null {
  const setEntry = useSpaceOpenRoomsRegistry();
  const state: SpaceRoomUiState = useSpaceRoom(() => props.spaceId);

  createEffect(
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

export function SpaceRoomCandidate(props: {
  readonly spaceId: string;
}): JSX.Element {
  const rooms = useSpaceOpenRooms();
  const presence = useSpacePresence(() => props.spaceId);
  const admitted = createMemo(() => presence().status === 'active');
  const preview = useSpaceJoinSnapshot(
    () => props.spaceId,
    () => false
  );
  const moduleReady = useSpaceModuleReady();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const needsRoom = createMemo(
    () =>
      admitted() ||
      (rooms.viewingIds().has(props.spaceId) && preview().status === 'live')
  );
  createEffect(
    () => ({
      pending: needsRoom() && !moduleReady(),
      viewing: rooms.viewingIds().has(props.spaceId),
    }),
    ({ pending }) => {
      if (pending) ensureGamesLoaded();
    }
  );
  return (
    <Show when={moduleReady() && needsRoom()}>
      <Show
        when={admitted()}
        fallback={
          <SpaceOpenRoomSlot spaceId={props.spaceId} admitted={false} />
        }
      >
        <SpaceOpenRoomSlot spaceId={props.spaceId} admitted />
      </Show>
    </Show>
  );
}
