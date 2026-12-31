import { createSteadyEffect } from '@platform/clock-client/steady';
import type { AnyRoomClient } from '@platform/room-client/room-clients-context';
import { RoomClientsProvider } from '@platform/room-client/room-clients-context';
import { createRoomSnapshot } from '@platform/room-client/room-signals';
import type { RoomState } from '@platform/room-shared/types';
import { useMyId } from '@product/auth-client/use-current-user';
import { spaceDeviceCanControl } from '@product/spaces-device-shared/space-device-in-control';
import { SPACE_ROOM_MODULE_NAME } from '@product/spaces-shared/space-room-topic';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, createMemo, useContext } from 'solid-js';
import {
  useSpaceOpenRoomEntry,
  useSpaceOpenRooms,
} from './space-open-rooms-store';

export type SpaceRoomProviderProps = {
  readonly spaceId: string | Accessor<string>;
  readonly children: JSX.Element;
};

type SpaceRoomSession = {
  readonly spaceId: string;
  readonly clientId: string | null;
  readonly state: Accessor<RoomState>;
};

const SpaceRoomSessionContext = createContext<SpaceRoomSession | null>(null);

function resolveId(spaceId: string | Accessor<string>): string {
  return typeof spaceId === 'string' ? spaceId : spaceId();
}

export function useSpaceInControl(spaceId: string | Accessor<string>) {
  const session = useContext(SpaceRoomSessionContext);
  const memberId = useMyId();
  return createMemo(() => {
    if (session === null || session.spaceId !== resolveId(spaceId)) return true;
    return spaceDeviceCanControl(session.state(), memberId(), session.clientId);
  });
}

export function useSpaceRoomClientId(): Accessor<string | null> {
  const ctx = useContext(SpaceRoomSessionContext);
  return () => (ctx === null ? null : ctx.clientId);
}

export function useHasSpaceRoomSession(): boolean {
  return useContext(SpaceRoomSessionContext) !== null;
}

export function useSpaceRoomSessionId(): Accessor<string | null> {
  const ctx = useContext(SpaceRoomSessionContext);
  return () => (ctx === null ? null : ctx.spaceId);
}

/**
 * Bridges the app-scoped open-space room into {@link SPACE_ROOM_NAME} for
 * detail UI. Does not open or destroy sockets — that is owned by
 * {@link SpaceOpenRoomsProvider}.
 */
export function SpaceRoomProvider(props: SpaceRoomProviderProps): JSX.Element {
  const spaceId = createMemo(() => resolveId(props.spaceId));
  const entry = useSpaceOpenRoomEntry(spaceId);
  const rooms = useSpaceOpenRooms();
  createSteadyEffect(spaceId, (id) => rooms.view(id));
  const roomMap = createMemo((): ReadonlyMap<string, AnyRoomClient> | null => {
    const current = entry();
    if (current === null) return null;
    const m = new Map<string, AnyRoomClient>();
    m.set(SPACE_ROOM_MODULE_NAME, current.room);
    return m;
  });
  const session: SpaceRoomSession = {
    state: createRoomSnapshot(() => entry()?.room ?? null),
    get spaceId() {
      return spaceId();
    },
    get clientId() {
      return entry()?.clientId ?? null;
    },
  };
  return (
    <SpaceRoomSessionContext value={session}>
      <RoomClientsProvider rooms={roomMap()}>
        {props.children}
      </RoomClientsProvider>
    </SpaceRoomSessionContext>
  );
}
