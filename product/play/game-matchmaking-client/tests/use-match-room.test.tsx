import { afterEach, expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import * as kvSolid from '@platform/kv-client/solid';
import {
  RoomClient,
  type RoomClientConfig,
} from '@platform/room-client/room-client';
import type { ClientTransport } from '@platform/room-shared/transport';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  createTurnGames,
  type PlayedPosition,
  type RegisteredTurnGame,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { IdProvider } from '@platform/uuid-client/solid';
import * as configContext from '@product/auth-client/config-service-context';
import * as currentUser from '@product/auth-client/use-current-user';
import * as authToken from '@product/auth-client/use-fresh-auth-token';
import {
  readStandaloneDeviceControl,
  useMatchRoom,
} from '@product/game-matchmaking-client/use-match-room';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import * as matchInput from '@product/game-session-shared/simulation-match-input';
import * as transportFactory from '@product/spaces-client/room-transport-factory';
import * as spaceRoomContext from '@product/spaces-client/space-room-context';
import * as spaceRoomSelector from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

type RoomStateActor = NonNullable<
  RoomClientConfig<
    RoomState,
    RoomCommandPayload,
    RoomEvent,
    string
  >['stateActor']
>;

function stubGame(id: string): RegisteredTurnGame {
  const prefix = `${id}:`;
  return {
    rules: {
      id,
      recognizes: (position) => position.startsWith(prefix),
      initial: () => `${prefix}0`,
      play(position, action, history): PlayedPosition | null {
        if (action !== 'step') return null;
        return {
          position: `${position}+`,
          history: history === '' ? 'step' : `${history} step`,
          turn: 'black',
          label: 'step',
          winner: null,
          reason: null,
        };
      },
      replay: () => `${prefix}0`,
      legal: () => ['step'],
      canWin: () => true,
      moves: () => [],
    },
    capabilities: {
      'vs-human': {},
      history: { record: () => '' },
      matchmaking: {
        namespace: `${id}/`,
        notice: {
          side: (side) => side,
          ending: () => undefined,
        },
      },
    },
  };
}

function makeFakeTransport(
  onDestroy: () => void,
  probeLiveness: () => void
): ClientTransport {
  let destroyed = false;
  return {
    isConnected: false,
    probeLiveness,
    connect: () => undefined,
    sendJson: () => undefined,
    subscribe: () => () => undefined,
    onHandlers: () => () => undefined,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      onDestroy();
    },
  };
}

function makeMemoryKv(): ReturnType<typeof kvSolid.useKv> {
  const kv: ReturnType<typeof kvSolid.useKv> = {
    get: async () => null,
    put: async () => undefined,
    zap: async () => undefined,
    tx: async (fn) => fn(kv),
  };
  return kv;
}

function stubMatchRoomPorts(createTransport: () => ClientTransport) {
  const kv = makeMemoryKv();
  return [
    spyOn(configContext, 'useConfigService').mockReturnValue({
      getApiUrl: () => 'https://api.example.invalid',
    }),
    spyOn(currentUser, 'useMyId').mockReturnValue(() => 'alice'),
    spyOn(currentUser, 'useMyDeviceId').mockReturnValue(() => 'device-1'),
    spyOn(spaceRoomContext, 'useSpaceRoomClientId').mockReturnValue(
      () => 'client-1'
    ),
    spyOn(spaceRoomContext, 'useSpaceRoomSessionId').mockReturnValue(
      () => 'space-1'
    ),
    spyOn(spaceRoomSelector, 'useSpaceRoomSelector').mockReturnValue(
      () => ({})
    ),
    spyOn(transportFactory, 'useCreateRoomTransport').mockReturnValue(
      createTransport
    ),
    spyOn(authToken, 'useGetFreshAuthToken').mockReturnValue(async () => null),
    spyOn(kvSolid, 'useKv').mockReturnValue(kv),
  ];
}

async function drainOpens(pendingOpens: Promise<unknown>[]): Promise<void> {
  for (let pass = 0; pass < 4 && pendingOpens.length > 0; pass += 1) {
    const batch = pendingOpens.splice(0);
    await Promise.all(batch);
  }
  await Promise.resolve();
  await Promise.resolve();
}

function mountMatchRoom(initialRules: TurnGames, gameId: string) {
  const time = createHarnessClock();
  const device = createControllableLifecycle();
  const [rules, setRules] = createSignal<TurnGames>(initialRules);
  let opening: () => boolean = () => false;
  function Probe() {
    opening = useMatchRoom(() => gameId).opening;
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => 'id-1'} random={() => 0.5}>
        <TurnGamesProvider rules={rules()} presentations={[]}>
          <AppLifecycleProvider value={device.lifecycle}>
            <Probe />
          </AppLifecycleProvider>
        </TurnGamesProvider>
      </IdProvider>
    </ClockProvider>
  ));
  flush();
  return {
    opening: () => opening(),
    setForeground: device.setForeground,
    setRules: (next: TurnGames) => {
      setRules(next);
      flush();
    },
  };
}

function trackRoomOpen(
  realOpen: typeof RoomClient.open,
  stateActors: (RoomStateActor | undefined)[],
  onClose: () => void,
  gate: Promise<void> | undefined
) {
  return async <
    S2 extends RoomState,
    C2 extends RoomCommandPayload,
    E2 extends RoomEvent,
    I2,
  >(
    config: RoomClientConfig<S2, C2, E2, I2>
  ): Promise<RoomClient<S2, C2, E2, I2>> => {
    stateActors.push(config.stateActor);
    const room = await realOpen(config);
    const realClose = room.close.bind(room);
    spyOn(room, 'close').mockImplementation(() => {
      onClose();
      realClose();
    });
    if (gate !== undefined) await gate;
    return room;
  };
}

function trackTransports() {
  const probes: number[] = [];
  let opened = 0;
  let destroyed = 0;
  const createTransport = () => {
    const id = ++opened;
    return makeFakeTransport(
      () => {
        destroyed += 1;
      },
      () => {
        probes.push(id);
      }
    );
  };
  return { createTransport, probes, destroyedTransports: () => destroyed };
}

function captureRealRoomOpens(gate?: Promise<void>) {
  const realOpen: typeof RoomClient.open = RoomClient.open.bind(RoomClient);
  const realCreate = matchInput.createMatchRoomModule;
  const stateActors: (RoomStateActor | undefined)[] = [];
  const pendingOpens: Promise<unknown>[] = [];
  const modules: ReturnType<typeof matchInput.createMatchRoomModule>[] = [];
  const passedRules: (TurnGames | undefined)[] = [];
  let closedRooms = 0;
  const createSpy = spyOn(
    matchInput,
    'createMatchRoomModule'
  ).mockImplementation((rules) => {
    passedRules.push(rules);
    const mod = realCreate(rules);
    modules.push(mod);
    return mod;
  });
  const openRoom = trackRoomOpen(
    realOpen,
    stateActors,
    () => {
      closedRooms += 1;
    },
    gate
  );
  const openSpy = spyOn(RoomClient, 'open').mockImplementation(
    <
      S2 extends RoomState,
      C2 extends RoomCommandPayload,
      E2 extends RoomEvent,
      I2,
    >(
      config: RoomClientConfig<S2, C2, E2, I2>
    ): Promise<RoomClient<S2, C2, E2, I2>> => {
      const promise = openRoom(config);
      pendingOpens.push(promise);
      return promise;
    }
  );
  const { createTransport, probes, destroyedTransports } = trackTransports();
  const stubs = stubMatchRoomPorts(createTransport);
  return {
    probes,
    stateActors,
    modules,
    passedRules,
    closedRooms: () => closedRooms,
    destroyedTransports,
    waitForOpens: () => drainOpens(pendingOpens),
    restore: () => {
      cleanup();
      openSpy.mockRestore();
      createSpy.mockRestore();
      for (const stub of stubs) stub.mockRestore();
    },
  };
}

function expectCompactReduction(
  mod: ReturnType<typeof matchInput.createMatchRoomModule> | undefined,
  rules: TurnGames
) {
  if (mod === undefined) throw new Error('expected match room module');
  const startGame: MatchRoomGame = {
    id: 'match-1',
    white_id: 'alice',
    black_id: 'bob',
    revision: 1,
    fen: 'stub-match:0',
    pgn: '',
    turn: 'alice',
    outcome: 'ongoing',
    paused_at_ms: null,
    reason: null,
  };
  const seed = { [MATCH_GAME_KEY]: startGame };
  const compactEvent = matchInput.MatchMoveCompact([2, 'step']);
  expect(mod.reduce(seed, compactEvent)).toEqual(
    matchInput.createMatchRoomModule(rules).reduce(seed, compactEvent)
  );
}

test('useMatchRoom waits for non-empty rules, passes matching stateActor and rules module, and reopens only when registry changes', async () => {
  const harness = captureRealRoomOpens();
  try {
    const view = mountMatchRoom(createTurnGames([]), 'match-1');
    await harness.waitForOpens();
    expect(harness.stateActors).toHaveLength(0);
    expect(view.opening()).toBe(false);

    const firstRules = createTurnGames([stubGame('stub-match')]);
    view.setRules(firstRules);
    await harness.waitForOpens();
    expect(harness.stateActors).toHaveLength(1);
    expect(harness.passedRules[0]).toBe(firstRules);

    const firstActor = harness.stateActors[0];
    expect(firstActor).toMatchObject({
      name: 'match-room',
      registry: JSON.stringify(['stub-match']),
    });
    if (firstActor === undefined || typeof firstActor === 'string') {
      throw new Error('expected structured stateActor');
    }
    expect(firstActor.seat()).toEqual({ host: false, clientId: null });
    expectCompactReduction(harness.modules[0], firstRules);

    view.setRules(createTurnGames([stubGame('stub-match')]));
    await harness.waitForOpens();
    expect(harness.stateActors).toHaveLength(1);
    expect(harness.closedRooms()).toBe(0);

    view.setRules(
      createTurnGames([stubGame('stub-match'), stubGame('second-match')])
    );
    await harness.waitForOpens();
    expect(harness.stateActors).toHaveLength(2);
    expect(harness.closedRooms()).toBe(1);
    expect(harness.destroyedTransports()).toBe(1);
    expect(harness.stateActors[1]).toMatchObject({
      name: 'match-room',
      registry: JSON.stringify(['stub-match', 'second-match']),
    });

    cleanup();
    expect(harness.closedRooms()).toBe(2);
    expect(harness.destroyedTransports()).toBe(2);
  } finally {
    harness.restore();
  }
});

test('useMatchRoom closes a late-resolving room if disposed before open resolves', async () => {
  const gate = Promise.withResolvers<void>();
  const harness = captureRealRoomOpens(gate.promise);
  try {
    mountMatchRoom(createTurnGames([stubGame('stub-match')]), 'match-2');
    expect(harness.stateActors).toHaveLength(1);
    cleanup();
    expect(harness.destroyedTransports()).toBe(1);
    gate.resolve();
    await harness.waitForOpens();
    expect(harness.closedRooms()).toBe(1);
  } finally {
    harness.restore();
  }
});

// regression: returning-player-stays-away
test('returning to the app probes only the current match connection', async () => {
  const harness = captureRealRoomOpens();
  try {
    const first = stubGame('stub-match');
    const view = mountMatchRoom(createTurnGames([first]), 'match-1');
    await harness.waitForOpens();
    view.setForeground(false);
    expect(harness.probes).toEqual([]);
    view.setForeground(true);
    expect(harness.probes).toEqual([1]);

    view.setForeground(false);
    view.setRules(createTurnGames([first, stubGame('second-match')]));
    await harness.waitForOpens();
    view.setForeground(true);
    expect(harness.probes).toEqual([1, 2]);

    cleanup();
    view.setForeground(false);
    view.setForeground(true);
    expect(harness.probes).toEqual([1, 2]);
  } finally {
    harness.restore();
  }
});

test('readStandaloneDeviceControl persists clientId and token per owner across restarts', async () => {
  const store = new Map<string, Record<string, unknown>>();
  const openKv = (): ReturnType<typeof kvSolid.useKv> => {
    const kv: ReturnType<typeof kvSolid.useKv> = {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value) => {
        store.set(key, value);
      },
      zap: async (key) => {
        store.delete(key);
      },
      tx: async (fn) => fn(kv),
    };
    return kv;
  };
  let seq = 0;
  const createId = () => `tok-${++seq}`;
  const firstKv = openKv();
  const first = await readStandaloneDeviceControl(firstKv, 'alice', createId);
  const second = await readStandaloneDeviceControl(firstKv, 'alice', createId);
  expect(first).toEqual({ clientId: 'tok-1', token: 'tok-2' });
  expect(second).toBe(first);
  const restarted = await readStandaloneDeviceControl(
    openKv(),
    'alice',
    createId
  );
  expect(restarted).toEqual(first);
  const bob = await readStandaloneDeviceControl(firstKv, 'bob', createId);
  expect(bob).toEqual({ clientId: 'tok-3', token: 'tok-4' });
  expect(store.size).toBe(2);
});
