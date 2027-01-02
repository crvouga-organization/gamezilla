import { createSteadyEffect } from '@platform/clock-client/steady';
import type { SpacePresence } from '@product/spaces-shared/resolve-space-presence';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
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

type Standing = 'not-read-yet' | 'looking' | 'admitted';

const STANDING = {
  loading: 'not-read-yet',
  join: 'looking',
  active: 'admitted',
} as const satisfies Record<SpacePresence['status'], Standing>;

export function SpaceRoomCandidate(props: {
  readonly spaceId: string;
  readonly isOpen: boolean;
}): JSX.Element {
  const rooms = useSpaceOpenRooms();
  const presence = useSpacePresence(() => props.spaceId);
  const standing = createMemo<Standing>(() => STANDING[presence().status]);
  const preview = useSpaceJoinSnapshot(
    () => props.spaceId,
    () => false
  );
  const moduleReady = useSpaceModuleReady();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const needsRoom = createMemo(
    () =>
      props.isOpen ||
      rooms.previewIds().has(props.spaceId) ||
      (rooms.viewingIds().has(props.spaceId) && preview().status === 'live')
  );
  createSteadyEffect(
    () => ({
      pending: needsRoom() && !moduleReady(),
      viewing:
        rooms.viewingIds().has(props.spaceId) ||
        rooms.previewIds().has(props.spaceId),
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
