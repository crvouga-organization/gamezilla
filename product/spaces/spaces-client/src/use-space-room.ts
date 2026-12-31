import { createLiveRead } from '@platform/async-client/live-read';
import { wallWebUserAgent } from '@platform/device-client/wall-web-device';
import { useKv } from '@platform/kv-client/solid';
import type { RoomClient } from '@platform/room-client/room-client';
import { createRoomStatus } from '@platform/room-client/room-signals';
import type { ClientTransport } from '@platform/room-shared/transport';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { useCreateId } from '@platform/uuid-client/solid';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useMyDeviceId, useMyId } from '@product/auth-client/use-current-user';
import {
  useFreshAuthToken,
  useGetFreshAuthToken,
} from '@product/auth-client/use-fresh-auth-token';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type SpaceClientPlace,
  spacePresenceClientId,
  spaceSessionId,
} from '@product/spaces-device-shared/space-presence-client-id';
import type { SpaceRoomConnectionBootstrap } from '@product/spaces-device-shared/space-room-connection-bootstrap';
import { type Accessor, createMemo } from 'solid-js';
import { useSpaceOpenRooms } from './space-open-rooms-store';
import { useRoomQueryRefresh } from './use-room-query-refresh';
import { useRoomResumeLiveness } from './use-room-resume-liveness';
import { useSpacePermissionScope } from './use-space-can';
import { useSpaceRoomConnection } from './use-space-room-connection';

type SpaceRoom = RoomClient<RoomState, RoomCommandPayload, RoomEvent, string>;

export type SpaceRoomUiState = {
  readonly room: SpaceRoom | null;
  readonly transport: ClientTransport | null;
  readonly isSynced: boolean;
  readonly roomActive: boolean;
  readonly clientId: string;
  readonly roomIsCurrent: (room: SpaceRoom) => boolean;
};

function resolveId(spaceId: string | Accessor<string>): string {
  return typeof spaceId === 'string' ? spaceId : spaceId();
}

function useSpaceRoomIdentity(
  spaceId: string | Accessor<string>,
  hostsSpace: Accessor<boolean>,
  roleKnown: Accessor<boolean>
) {
  const deviceId = useMyDeviceId();
  const memberId = useMyId();
  const createId = useCreateId();
  const rooms = useSpaceOpenRooms();
  const identity = createLiveRead(
    () => {
      const id = resolveId(spaceId);
      const device = deviceId();
      return id.length > 0 && device.length > 0 ? { id, device } : undefined;
    },
    ({ id, device }) =>
      rooms.clientId(id, device, () =>
        spaceSessionId(createId(), wallWebUserAgent())
      )
  );
  const sessionId = createMemo(() =>
    identity.loading() ? '' : (identity.shown() ?? '')
  );

  const bootstrap = createMemo((): SpaceRoomConnectionBootstrap | null => {
    const id = resolveId(spaceId);
    const device = deviceId();
    const member = memberId();
    const client = sessionId();
    if (
      id.length === 0 ||
      device.length === 0 ||
      member.length === 0 ||
      client.length === 0 ||
      !roleKnown()
    ) {
      return null;
    }
    return {
      spaceId: id,
      myId: member,
      hostsSpace: hostsSpace(),
      installId: device,
      clientId: client,
    };
  });
  const place = (): SpaceClientPlace => {
    if (rooms.viewingIds().has(resolveId(spaceId))) return 'viewing';
    return hostsSpace() ? 'hosting-from-lobby' : 'lobby';
  };
  const clientId = createMemo(() =>
    sessionId() ? spacePresenceClientId(sessionId(), place()) : ''
  );
  return { clientId, bootstrap };
}

export function useSpaceRoom(
  spaceId: string | Accessor<string>
): SpaceRoomUiState {
  const { scope, roleKnown } = useSpacePermissionScope(() =>
    resolveId(spaceId)
  );
  const hostsSpace = useCan(PERMISSION.spacesRunRoom, scope);
  const configService = useConfigService();
  const kv = useKv();
  const sessionToken = useFreshAuthToken();
  const getFreshToken = useGetFreshAuthToken();
  const { clientId, bootstrap } = useSpaceRoomIdentity(
    spaceId,
    hostsSpace,
    roleKnown
  );

  const { room, transport, connectedClientId, roomIsCurrent } =
    useSpaceRoomConnection({
      bootstrap,
      clientId,
      configService,
      kv,
      sessionToken,
      getFreshToken,
    });
  useRoomResumeLiveness(transport);
  useRoomQueryRefresh(transport);
  const status = createRoomStatus(room);
  const isSynced = createMemo(() => status().isSynced);
  return {
    get room() {
      return room();
    },
    get transport() {
      return transport();
    },
    get roomActive() {
      return room() !== null;
    },
    get isSynced() {
      return isSynced();
    },
    get clientId() {
      return connectedClientId();
    },
    roomIsCurrent,
  };
}
