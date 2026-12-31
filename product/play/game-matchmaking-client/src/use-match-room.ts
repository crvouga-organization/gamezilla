import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { onAppResume } from '@platform/device-shared/web-app-lifecycle';
import { useKv } from '@platform/kv-client/solid';
import type { Message } from '@platform/message-shared/message';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { createRoomConnectionKey } from '@platform/room-client/room-connection-key';
import { createRoomSnapshot } from '@platform/room-client/room-signals';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import type { RoomState } from '@platform/room-shared/types';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useCreateId, useRandom } from '@platform/uuid-client/solid';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useMyDeviceId, useMyId } from '@product/auth-client/use-current-user';
import { useGetFreshAuthToken } from '@product/auth-client/use-fresh-auth-token';
import { matchPresence } from '@product/game-matchmaking-shared/match-presence';
import {
  MATCH_ROOM_MODULE,
  matchRoomGame,
  matchRoomModule,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { SubmitMatchSimulationInput } from '@product/game-session-shared/simulation-match-input';
import {
  RequestSimulationSnapshot,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { useCreateRoomTransport } from '@product/spaces-client/room-transport-factory';
import {
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from '@product/spaces-client/space-room-context';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { type Accessor, createSignal } from 'solid-js';

export type MatchRoomClient = RoomClient<RoomState, Message, Message, string>;

export type MatchRoomPorts = {
  readonly prepareSignal: (payload: Message) => Message | null;
  readonly createTransport: ReturnType<typeof useCreateRoomTransport>;
  readonly getToken: ReturnType<typeof useGetFreshAuthToken>;
  readonly clock: ReturnType<typeof useClock>;
  readonly timers: ReturnType<typeof useTimers>;
  readonly createId: ReturnType<typeof useCreateId>;
  readonly random: ReturnType<typeof useRandom>;
  readonly kv: ReturnType<typeof useKv>;
  readonly setRoom: (room: MatchRoomClient | null) => void;
  readonly lifecycle: AppLifecycle;
};

export function openMatchRoom(
  [topic, identity, installId, apiUrl, clientId]: readonly [
    string,
    string,
    string,
    string,
    string,
  ],
  ports: MatchRoomPorts
): () => void {
  const transport = ports.createTransport({
    topic,
    module: MATCH_ROOM_MODULE,
    apiUrl,
    identity,
    installId,
    clientId,
    getSessionToken: ports.getToken,
    clock: ports.clock,
    timers: ports.timers,
    random: ports.random,
  });
  const keys = keyValueRoomClientKeywords(topic);
  let disposed = false;
  let opened: MatchRoomClient | null = null;
  ports.setRoom(null);
  const stopWatching = onAppResume(ports.lifecycle, () =>
    transport.probeLiveness?.()
  );
  void RoomClient.open({
    topic,
    module: matchRoomModule,
    stateActor: 'match-room',
    transport,
    identity,
    storage: new KeyValueClientRoomStorage(
      ports.kv,
      keys.committed,
      keys.queue
    ),
    clock: ports.clock,
    timers: ports.timers,
    createId: ports.createId,
    prepareSignal: (_state, payload) => ports.prepareSignal(payload),
  }).then((value) => {
    opened = value;
    if (disposed) value.close();
    else ports.setRoom(value);
  });
  return () => {
    disposed = true;
    opened?.close();
    stopWatching();
    transport.destroy();
    ports.setRoom(null);
  };
}

export function useMatchRoom(gameId: Accessor<string | undefined>) {
  const config = useConfigService();
  const myId = useMyId();
  const sourceClientId = useSpaceRoomClientId();
  const fallbackClientId = useCreateId()();
  const deviceId = useMyDeviceId();
  const [room, setRoom] = createSignal<MatchRoomClient | null>(null);
  const connectionKey = createRoomConnectionKey(() => {
    const id = gameId();
    const identity = myId();
    const installId = deviceId();
    return !id || !identity || !installId
      ? null
      : ([
          matchRoomTopic(id),
          identity,
          installId,
          config.getApiUrl(),
          sourceClientId() ?? fallbackClientId,
        ] as const);
  });
  const ports: MatchRoomPorts = {
    prepareSignal: useMatchSignal(),
    createTransport: useCreateRoomTransport(),
    getToken: useGetFreshAuthToken(),
    clock: useClock(),
    timers: useTimers(),
    createId: useCreateId(),
    random: useRandom(),
    kv: useKv(),
    setRoom,
    lifecycle: useAppLifecycle(),
  };
  createSteadyEffect(connectionKey, (key) =>
    key === null ? undefined : openMatchRoom(key, ports)
  );
  const state = createRoomSnapshot(room);
  return {
    game: () => matchRoomGame(state()),
    presence: () => matchPresence(state()),
    room,
    opening: () => connectionKey() !== null && room() === null,
  };
}

function useMatchSignal() {
  const session = useSpaceSessionStatus();
  const myId = useMyId();
  const sourceSpaceId = useSpaceRoomSessionId();
  const sourceClientId = useSpaceRoomClientId();
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  return (payload: Message) => {
    if (RequestSimulationSnapshot.is(payload)) return payload;
    const spaceId = sourceSpaceId();
    const clientId = sourceClientId();
    const control = controls()[myId()];
    if (
      session?.readOnly ||
      spaceId === null ||
      clientId === null ||
      control?.clientId !== clientId ||
      !SubmitSimulationInput.is(payload)
    )
      return null;
    return SubmitMatchSimulationInput({
      spaceId,
      clientId,
      token: control.token,
      input: payload,
    });
  };
}
