import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { onAppResume } from '@platform/device-shared/web-app-lifecycle';
import { useKv } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import { isPlainRecord, type Message } from '@platform/message-shared/message';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { RoomClient } from '@platform/room-client/room-client';
import { createRoomConnectionKey } from '@platform/room-client/room-connection-key';
import { createRoomSnapshot } from '@platform/room-client/room-signals';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import type { RoomState } from '@platform/room-shared/types';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useCreateId, useRandom } from '@platform/uuid-client/solid';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useMyDeviceId, useMyId } from '@product/auth-client/use-current-user';
import { useGetFreshAuthToken } from '@product/auth-client/use-fresh-auth-token';
import { matchPresence } from '@product/game-matchmaking-shared/match-presence';
import {
  MATCH_ROOM_MODULE,
  matchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import {
  STANDALONE_CONTROL_CLIENT_ID_KEY,
  STANDALONE_CONTROL_TOKEN_KEY,
  standaloneControlKey,
} from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  createMatchRoomModule,
  ReactToMatch,
  SubmitMatchSimulationInput,
} from '@product/game-session-shared/simulation-match-input';
import {
  RequestSimulationSnapshot,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { useOptionalLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { useCreateRoomTransport } from '@product/spaces-client/room-transport-factory';
import {
  useSpaceRoomClientId,
  useSpaceRoomSessionId,
} from '@product/spaces-client/space-room-context';
import { useSpaceMutationControl } from '@product/spaces-client/use-space-mutation-control';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { useTurnRules } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createSignal, untrack } from 'solid-js';

export type MatchRoomClient = RoomClient<RoomState, Message, Message, string>;

export type StandaloneDeviceControl = {
  readonly clientId: string;
  readonly token: string;
};

const standaloneControls = new WeakMap<
  Kv,
  Map<string, Promise<StandaloneDeviceControl>>
>();

function parseStandaloneControl(
  value: unknown
): StandaloneDeviceControl | null {
  if (!isPlainRecord(value)) return null;
  const clientId = value[STANDALONE_CONTROL_CLIENT_ID_KEY];
  const token = value[STANDALONE_CONTROL_TOKEN_KEY];
  return typeof clientId === 'string' &&
    clientId.length > 0 &&
    typeof token === 'string' &&
    token.length > 0
    ? { clientId, token }
    : null;
}

export function spaceArg(spaceId: string | undefined) {
  return spaceId === undefined || spaceId.length === 0 ? {} : { spaceId };
}

function isStandaloneSearchArg(
  search: {
    readonly search_id: string;
    readonly space_id?: string | null;
    readonly standing: string;
  } | null,
  args: unknown
): boolean {
  if (
    !isPlainRecord(args) ||
    !('searchId' in args) ||
    search?.standing !== 'waiting'
  )
    return false;
  return search.search_id === args['searchId'] && search.space_id == null;
}

export function useMultiplayerControlCapture(data: {
  readonly myId: Accessor<string>;
  readonly standalone: Accessor<boolean>;
  readonly rawSearch: Accessor<{
    readonly search_id: string;
    readonly space_id?: string | null;
    readonly standing: string;
  } | null>;
}) {
  const kv = useKv();
  const createId = useCreateId();
  const captureSpace = useSpaceMutationControl();
  return async <A>(args: A, online: boolean): Promise<A> => {
    if (!data.standalone() && !isStandaloneSearchArg(data.rawSearch(), args))
      return captureSpace(args, online);
    const control = await readStandaloneDeviceControl(
      kv,
      data.myId(),
      createId
    );
    const clean = {
      ...args,
      spaceControl: { clientId: control.clientId, token: control.token },
    };
    const omit = isPlainRecord(args) ? ['spaceId'] : Reflect.ownKeys(clean);
    for (const key of omit)
      if (key !== 'spaceControl') Reflect.deleteProperty(clean, key);
    return clean;
  };
}

export function readStandaloneDeviceControl(
  kv: Kv,
  ownerId: string,
  createId: () => string
): Promise<StandaloneDeviceControl> {
  if (ownerId.length === 0)
    return Promise.resolve({ clientId: createId(), token: createId() });
  let byOwner = standaloneControls.get(kv);
  if (byOwner === undefined) {
    byOwner = new Map();
    standaloneControls.set(kv, byOwner);
  }
  const existing = byOwner.get(ownerId);
  if (existing !== undefined) return existing;
  const pending = standaloneControlKey(ownerId)
    .then((key) =>
      kv.tx(async (tx) => {
        const stored = parseStandaloneControl(await tx.get(key));
        if (stored !== null) return stored;
        const created = { clientId: createId(), token: createId() };
        await tx.put(key, {
          [STANDALONE_CONTROL_CLIENT_ID_KEY]: created.clientId,
          [STANDALONE_CONTROL_TOKEN_KEY]: created.token,
        });
        return created;
      })
    )
    .catch((error: unknown) => {
      if (byOwner.get(ownerId) === pending) byOwner.delete(ownerId);
      throw error;
    });
  byOwner.set(ownerId, pending);
  return pending;
}

function useStandaloneRoomControl(
  myId: Accessor<string>,
  standalone: Accessor<boolean>
): Accessor<StandaloneDeviceControl | null> {
  const kv = useKv();
  const createId = useCreateId();
  const [control, setControl] = createSignal<StandaloneDeviceControl | null>(
    null
  );
  createSteadyEffect(
    () => (standalone() && myId().length > 0 ? myId() : null),
    (ownerId) => {
      if (ownerId === null) {
        setControl(null);
        return;
      }
      let live = true;
      void readStandaloneDeviceControl(kv, ownerId, createId).then((next) => {
        if (live) setControl(next);
      });
      return () => {
        live = false;
      };
    }
  );
  return control;
}

type MatchRoomPorts = {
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

function matchRoomRegistry(rules: TurnGames): string {
  return JSON.stringify(rules.games.map((game) => game.rules.id));
}

type MatchRoomKey = readonly [
  topic: string,
  identity: string,
  installId: string,
  apiUrl: string,
  clientId: string,
  registry: string,
];

function openMatchRoom(
  [topic, identity, installId, apiUrl, clientId, registry]: MatchRoomKey,
  rules: TurnGames,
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
    module: createMatchRoomModule(rules),
    stateActor: {
      name: 'match-room',
      registry,
      seat: () => ({ host: false, clientId: null }),
    },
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
    stopWatching();
    opened?.close();
    transport.destroy();
    ports.setRoom(null);
  };
}

function useMatchConnection(gameId: Accessor<string | undefined>) {
  const config = useConfigService();
  const myId = useMyId();
  const spaceId = useSpaceRoomSessionId();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const sourceClientId = useSpaceRoomClientId();
  const fallbackClientId = useCreateId()();
  const deviceId = useMyDeviceId();
  const rules = useTurnRules();
  const standaloneReady = () => {
    const id = spaceId();
    return !id || localSoloSpaces === null || localSoloSpaces.ready();
  };
  const standalone = () => {
    const id = spaceId();
    return (
      !id ||
      (localSoloSpaces !== null &&
        localSoloSpaces.ready() &&
        localSoloSpaces.isLocal(id))
    );
  };
  const standaloneControl = useStandaloneRoomControl(myId, standalone);
  const connectionKey = createRoomConnectionKey(() => {
    const id = gameId();
    const identity = myId();
    const installId = deviceId();
    const currentRules = rules();
    if (
      !id ||
      !identity ||
      !installId ||
      currentRules.games.length === 0 ||
      !standaloneReady()
    )
      return null;
    const clientId = standalone()
      ? standaloneControl()?.clientId
      : (sourceClientId() ?? fallbackClientId);
    if (!clientId) return null;
    return [
      matchRoomTopic(id),
      identity,
      installId,
      config.getApiUrl(),
      clientId,
      matchRoomRegistry(currentRules),
    ] as const;
  });
  return {
    connectionKey,
    rules,
    prepareSignal: useMatchSignal(standalone, standaloneControl),
  };
}

export function useMatchRoom(gameId: Accessor<string | undefined>) {
  const { connectionKey, rules, prepareSignal } = useMatchConnection(gameId);
  const [room, setRoom] = createSignal<MatchRoomClient | null>(null);
  const ports: MatchRoomPorts = {
    prepareSignal,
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
    key === null ? undefined : openMatchRoom(key, untrack(rules), ports)
  );
  const state = createRoomSnapshot(room);
  return {
    game: () => matchRoomGame(state()),
    presence: () => matchPresence(state()),
    room,
    opening: () => connectionKey() !== null && room() === null,
  };
}

function useMatchSignal(
  standalone: Accessor<boolean>,
  standaloneControl: Accessor<StandaloneDeviceControl | null>
) {
  const session = useSpaceSessionStatus();
  const myId = useMyId();
  const sourceSpaceId = useSpaceRoomSessionId();
  const sourceClientId = useSpaceRoomClientId();
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  const spaceControl = () => {
    const spaceId = sourceSpaceId();
    const clientId = sourceClientId();
    const control = controls()[myId()];
    if (spaceId === null || clientId === null || control?.clientId !== clientId)
      return null;
    return { spaceId, clientId, token: control.token };
  };
  return (payload: Message) => {
    if (RequestSimulationSnapshot.is(payload)) return payload;
    if (ReactToMatch.is(payload)) return session?.readOnly ? null : payload;
    if (session?.readOnly || !SubmitSimulationInput.is(payload)) return null;
    const control = standalone() ? standaloneControl() : spaceControl();
    if (control === null) return null;
    return SubmitMatchSimulationInput({ ...control, input: payload });
  };
}
