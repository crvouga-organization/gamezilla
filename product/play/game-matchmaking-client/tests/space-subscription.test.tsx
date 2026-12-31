import { afterEach, expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import * as currentUser from '@product/auth-client/use-current-user';
import * as matchRoomModule from '@product/game-matchmaking-client/use-match-room';
import {
  useMultiplayerData,
  useMultiplayerHost,
} from '@product/game-matchmaking-client/use-multiplayer-data';
import * as watchedMatchModule from '@product/game-matchmaking-client/use-watched-match';
import * as permissionsCanModule from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import * as localSoloModule from '@product/spaces-client/local-solo-spaces';
import * as spaceRoomModule from '@product/spaces-client/space-room-context';
import * as spaceCanModule from '@product/spaces-client/use-space-can';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

type SubCall = {
  readonly name: string;
  readonly params: Record<string, unknown>;
};

function makeLocalSoloDouble(
  ready: () => boolean,
  isLocal: (spaceId: string) => boolean
): localSoloModule.LocalSoloSpaces {
  return {
    ready,
    whenReady: async () => undefined,
    isLocal,
    isActiveLocal: isLocal,
    isSharing: () => false,
    register: async () => undefined,
    setTitle: async () => undefined,
    markStopped: async () => undefined,
    whileKept: async () => false,
    waitUntilPromoted: async () => 'promoted',
    promote: async () => undefined,
  };
}

function createSubscriptionSpyEngine() {
  const subscriptions: SubCall[] = [];
  const refreshReasons: string[] = [];
  let unsubscribes = 0;
  const engine = fakeSyncEngine({
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
    watch: (_query: Sql<Record<string, unknown>>) => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    subscribeQueries: (queries) => {
      for (const query of queries) {
        subscriptions.push({ name: query.name, params: query.params });
      }
      return {
        ready: Promise.resolve(true),
        unsubscribe: () => {
          unsubscribes += 1;
        },
      };
    },
    refreshQueries: async (reason) => {
      refreshReasons.push(reason ?? 'unspecified');
    },
  });
  return {
    engine,
    subscriptions,
    refreshReasons,
    unsubscribes: () => unsubscribes,
  };
}

type MountOptions = {
  readonly spaceId?: () => string | null;
  readonly canWatch?: () => boolean;
  readonly localSolo?: localSoloModule.LocalSoloSpaces | null;
};

function createSubscriptionControls() {
  const [spaceId, setSpaceId] = createSignal<string | null>('space-1');
  const [canWatch] = createSignal(true);
  const [ready, setReady] = createSignal(true);
  const [localIds, setLocalIds] = createSignal<ReadonlySet<string>>(new Set());
  const [room] = createSignal<matchRoomModule.MatchRoomClient | null>(null);
  return {
    spaceId,
    canWatch,
    ready,
    localIds,
    room,
    setSpaceId: (next: string | null) => {
      setSpaceId(next);
      flush();
    },
    setReady: (next: boolean) => {
      setReady(next);
      flush();
    },
    setLocalIds: (next: ReadonlySet<string>) => {
      setLocalIds(next);
      flush();
    },
  };
}

function stubSubscriptionHooks(
  controls: ReturnType<typeof createSubscriptionControls>,
  options?: MountOptions
) {
  const localSolo =
    options && 'localSolo' in options
      ? (options.localSolo ?? null)
      : makeLocalSoloDouble(controls.ready, (id) =>
          controls.localIds().has(id)
        );
  return [
    spyOn(currentUser, 'useMyId').mockReturnValue(() => 'alice'),
    spyOn(spaceRoomModule, 'useSpaceRoomSessionId').mockReturnValue(
      options?.spaceId ?? controls.spaceId
    ),
    spyOn(spaceCanModule, 'useSpaceCan').mockImplementation(
      (_spaceId, permission) =>
        permission === PERMISSION.gameMultiplayerWatch
          ? (options?.canWatch ?? controls.canWatch)
          : () => false
    ),
    spyOn(permissionsCanModule, 'useCan').mockReturnValue(() => true),
    spyOn(watchedMatchModule, 'useWatchedMatch').mockReturnValue(
      () => undefined
    ),
    spyOn(matchRoomModule, 'useMatchRoom').mockReturnValue({
      game: () => null,
      presence: () => ({}),
      room: controls.room,
      opening: () => false,
    }),
    spyOn(localSoloModule, 'useOptionalLocalSoloSpaces').mockReturnValue(
      localSolo
    ),
  ];
}

function renderSubscriptionProbe(
  hook: 'data' | 'host',
  engine: ReturnType<typeof fakeSyncEngine>
): void {
  const time = createHarnessClock();
  function Probe() {
    if (hook === 'data') {
      useMultiplayerData(() => 'custom');
    } else {
      useMultiplayerHost();
    }
    return null;
  }
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SyncEngineProvider value={engine}>
        <TurnGamesProvider rules={createTurnGames([])} presentations={[]}>
          <Probe />
        </TurnGamesProvider>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
}

function mountSubscriptionHook(hook: 'data' | 'host', options?: MountOptions) {
  const controls = createSubscriptionControls();
  const spy = createSubscriptionSpyEngine();
  const stubs = stubSubscriptionHooks(controls, options);
  renderSubscriptionProbe(hook, spy.engine);
  return {
    subscriptions: spy.subscriptions,
    refreshReasons: spy.refreshReasons,
    unsubscribes: spy.unsubscribes,
    setSpaceId: controls.setSpaceId,
    setReady: controls.setReady,
    setLocalIds: controls.setLocalIds,
    [Symbol.dispose]: () => {
      cleanup();
      for (const stub of stubs) stub.mockRestore();
    },
  };
}

for (const hook of ['data', 'host'] as const) {
  test(`${hook} subscribes without calling refreshQueries and unsubscribes on cleanup`, () => {
    const view = mountSubscriptionHook(hook);
    try {
      expect(view.refreshReasons).toEqual([]);
      expect(view.subscriptions).toEqual([
        { name: 'chessMultiplayerSpace', params: { spaceId: 'space-1' } },
      ]);
      expect(view.unsubscribes()).toBe(0);
    } finally {
      view[Symbol.dispose]();
    }
    expect(view.unsubscribes()).toBe(1);
    expect(view.refreshReasons).toEqual([]);
  });

  test(`${hook} skips subscription when watch permission is denied`, () => {
    const [allowed, setAllowed] = createSignal(false);
    using view = mountSubscriptionHook(hook, { canWatch: allowed });
    expect(view.subscriptions).toEqual([]);
    expect(view.refreshReasons).toEqual([]);

    setAllowed(true);
    flush();
    expect(view.subscriptions).toEqual([
      { name: 'chessMultiplayerSpace', params: { spaceId: 'space-1' } },
    ]);
    expect(view.unsubscribes()).toBe(0);

    setAllowed(false);
    flush();
    expect(view.unsubscribes()).toBe(1);
    expect(view.refreshReasons).toEqual([]);
  });

  test(`${hook} skips subscription while localSoloSpaces is unready or marks the space local`, () => {
    using view = mountSubscriptionHook(hook);
    expect(view.subscriptions).toHaveLength(1);

    view.setLocalIds(new Set(['space-1']));
    expect(view.unsubscribes()).toBe(1);

    view.setSpaceId('space-2');
    expect(view.subscriptions).toEqual([
      { name: 'chessMultiplayerSpace', params: { spaceId: 'space-1' } },
      { name: 'chessMultiplayerSpace', params: { spaceId: 'space-2' } },
    ]);

    view.setReady(false);
    expect(view.unsubscribes()).toBe(2);

    view.setSpaceId('space-3');
    expect(view.subscriptions).toHaveLength(2);
    expect(view.refreshReasons).toEqual([]);
  });

  test(`${hook} subscribes when localSoloSpaces provider is absent`, () => {
    using view = mountSubscriptionHook(hook, { localSolo: null });
    expect(view.subscriptions).toEqual([
      { name: 'chessMultiplayerSpace', params: { spaceId: 'space-1' } },
    ]);
    expect(view.refreshReasons).toEqual([]);
  });
}

test('data switches to standalone queries without spaces join for local solo spaces', () => {
  const watchedSql: string[] = [];
  const controls = createSubscriptionControls();
  controls.setLocalIds(new Set(['space-1']));
  const spy = createSubscriptionSpyEngine();
  const baseWatch = spy.engine.watch.bind(spy.engine);
  spy.engine.watch = (query) => {
    watchedSql.push(query.sql);
    return baseWatch(query);
  };
  const stubs = stubSubscriptionHooks(controls);
  let standalone = false;
  let seeks = false;
  const time = createHarnessClock();
  function Probe() {
    const data = useMultiplayerData(() => 'custom');
    standalone = data.standalone();
    seeks = data.seeksForSpace();
    return null;
  }
  try {
    render(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <SyncEngineProvider value={spy.engine}>
          <TurnGamesProvider rules={createTurnGames([])} presentations={[]}>
            <Probe />
          </TurnGamesProvider>
        </SyncEngineProvider>
      </ClockProvider>
    ));
    flush();
    expect(standalone).toBe(true);
    expect(seeks).toBe(true);
    expect(spy.subscriptions).toEqual([]);
    const gameOrSearch = watchedSql.filter(
      (statement) =>
        statement.includes('chess_multiplayer_games') ||
        statement.includes('chess_opponent_searches')
    );
    expect(gameOrSearch.length).toBeGreaterThanOrEqual(2);
    for (const statement of gameOrSearch) {
      expect(statement).not.toContain('JOIN spaces');
    }
  } finally {
    cleanup();
    for (const stub of stubs) stub.mockRestore();
  }
});
