import {
  useRoomCommand,
  useRoomDispatch,
  useRoomSelector,
  useRoomStatus,
} from '@platform/room-client/room-clients-context';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { SPACE_ROOM_MODULE_NAME } from '@product/spaces-shared/space-room-topic';
import { type Accessor, createMemo, untrack } from 'solid-js';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceStartedHere } from './space-admissions-in-flight';
import { useHeldGameOf } from './space-module-context';
import {
  useSpaceOpenRoomEntry,
  useSpaceOpenRooms,
} from './space-open-rooms-store';
import { useSpaceRoomSessionId } from './space-room-context';

export const SPACE_ROOM_NAME = SPACE_ROOM_MODULE_NAME;

export function useSpaceRoomSelector<R>(
  selector: (state: RoomState) => R
): Accessor<R> {
  return useRoomSelector(SPACE_ROOM_NAME, selector);
}

export function useSpaceRoomDispatch(): (payload: RoomCommandPayload) => void {
  const spaceId = useSpaceRoomSessionId();
  const openRooms = useSpaceOpenRooms();
  const registryDispatch = useRoomDispatch(SPACE_ROOM_NAME);
  return (payload: RoomCommandPayload) => {
    const id = untrack(spaceId);
    if (id !== null && id.length > 0) {
      openRooms.dispatch(id, payload);
      return;
    }
    registryDispatch(payload);
  };
}

export function useSpaceRoomCommand() {
  const spaceId = useSpaceRoomSessionId();
  const openRooms = useSpaceOpenRooms();
  const registryCommand = useRoomCommand(SPACE_ROOM_NAME);
  return (payload: RoomCommandPayload) => {
    const id = untrack(spaceId);
    if (!id) return registryCommand(payload);
    const entry = openRooms.getEntry(id);
    return entry?.isCurrent() ? entry.room.command(payload) : undefined;
  };
}

export function useSpaceRoomSendWaiting(): () => void {
  const spaceId = useSpaceRoomSessionId();
  const openRooms = useSpaceOpenRooms();
  return () => {
    const id = untrack(spaceId);
    if (id !== null) openRooms.getEntry(id)?.room.sendWaiting();
  };
}

export function useGameUnderWay(): () => string | null {
  const heldGameOf = useHeldGameOf();
  const spaceId = useSpaceRoomSessionId();
  const openRooms = useSpaceOpenRooms();
  return () => {
    const id = untrack(spaceId);
    const entry = id === null ? null : openRooms.getEntry(id);
    return entry ? (heldGameOf(entry.room.state.read())?.game ?? null) : null;
  };
}

export function useSpaceRoomStatus() {
  return useRoomStatus(SPACE_ROOM_NAME);
}

export function useSpaceRoomStatusField<
  K extends keyof ReturnType<ReturnType<typeof useSpaceRoomStatus>>,
>(key: K) {
  const status = useSpaceRoomStatus();
  return createMemo(() => status()[key]);
}

function useSpaceAwaitsFirstMeeting(): Accessor<boolean> {
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const startedHere = useSpaceStartedHere(
    () => spaceId() ?? '',
    () => entry()?.room
  );
  const status = useSpaceRoomStatus();
  const awaited = createMemo<string | null>((before) => {
    const { isConnected, isSynced, hasRoster } = status();
    if (isConnected && isSynced && hasRoster) return null;
    return before === spaceId() || startedHere() ? spaceId() : null;
  });
  return () => awaited() !== null;
}

export function useSpaceReachesServer(): Accessor<boolean> {
  const engine = useSyncEngine();
  const spaceId = useSpaceRoomSessionId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const awaitsFirstMeeting = useSpaceAwaitsFirstMeeting();
  return createMemo(() => {
    const id = spaceId();
    if (
      localSoloSpaces !== null &&
      id !== null &&
      (!localSoloSpaces.ready() || localSoloSpaces.isLocal(id))
    ) {
      return false;
    }
    return reachesServer(engine.status()) && !awaitsFirstMeeting();
  });
}

export function useSpaceCaughtUp(): Accessor<boolean> {
  const reaches = useSpaceReachesServer();
  const synced = useSpaceRoomStatusField('isSynced');
  return createMemo(() => synced() || !reaches());
}
