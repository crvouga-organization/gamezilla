import {
  ContentWatchAttr,
  type WatchedContentAttempt,
} from '@libs/game-puzzle-shared-ts/content-trail-selection';
import {
  type SpaceOpenRoomEntry,
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@libs/spaces-client-ts/space-open-rooms-store';
import { SpaceRoomProvider } from '@libs/spaces-client-ts/space-room-context';
import { SpacesNavProvider } from '@libs/spaces-client-ts/spaces-nav-context';
import type { JSX } from '@solidjs/web';
import { onSettled, untrack } from 'solid-js';
import { STORY_ME, type StoryTables } from './content-story-engine.example';

const SPACE = 'story-space';
const HOST = '0d000000-0000-4000-8000-00000000000d';

/** What this device knows of the space: who hosts it, or null while reading. */
export function spaceTables(role: 'host' | 'guest' | 'unknown'): StoryTables {
  return {
    spaces: () =>
      role === 'unknown'
        ? null
        : [
            {
              id: SPACE,
              host_member_id: role === 'host' ? STORY_ME : HOST,
              host_account_id: role === 'host' ? STORY_ME : HOST,
              stopped_at: null,
              deleted_at: null,
              is_open: 1,
              is_member: 1,
            },
          ],
  };
}

type SpaceRoom = SpaceOpenRoomEntry['room'];

/** A value in the room that nobody changes while the story is open. */
function still<T>(value: T) {
  return { read: () => value, watch: () => () => undefined };
}

type RoomState = ReturnType<SpaceRoom['state']['read']>;

/** The parts of a room the screens read; the rest of the client is not drawn. */
type RoomSurface = Pick<
  SpaceRoom,
  'state' | 'status' | 'history' | 'roster' | 'command'
>;

function storyRoom(state: RoomState): SpaceRoom {
  const status = {
    isConnected: true,
    isSynced: true,
    hasSyncedState: true,
    hasRoster: true,
    closed: false,
    lastError: null,
  };
  const surface: RoomSurface = {
    state: still(state),
    status: still(status),
    history: still([]),
    roster: still([]),
    command: () => ({
      id: 'story-command',
      error: null,
      wait: async () => ({ kind: 'committed', entries: [], throughSeq: 0 }),
    }),
  };
  return surface as SpaceRoom;
}

function OpenRoom(props: { readonly room: SpaceRoom }): JSX.Element {
  const register = useSpaceOpenRoomsRegistry();
  onSettled(() => {
    register(SPACE, {
      admitted: true,
      room: untrack(() => props.room),
      clientId: 'story-device',
      isCurrent: () => true,
    });
  });
  return null;
}

/** The person is in a space, where the host may have a puzzle open. */
export function StorySpace(props: {
  readonly watched?: WatchedContentAttempt | null | undefined;
  /** Whatever else the space's room holds. */
  readonly state?: RoomState | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <SpaceOpenRoomsStoreProvider>
      <OpenRoom
        room={storyRoom(
          untrack(() => ({
            ...ContentWatchAttr.active(props.watched ?? null),
            ...props.state,
          }))
        )}
      />
      <SpaceRoomProvider spaceId={SPACE}>
        <SpacesNavProvider>{props.children}</SpacesNavProvider>
      </SpaceRoomProvider>
    </SpaceOpenRoomsStoreProvider>
  );
}
