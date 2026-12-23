import { afterEach, expect, test } from 'bun:test';
import { MultiplayerRatingsView } from '@libs/game-matchmaking-client-ts/multiplayer-ratings-view';
import { SyncedMatchActivity } from '@libs/game-matchmaking-client-ts/profile-match-activity';
import { SyncedMatchLeaderboard } from '@libs/game-matchmaking-client-ts/profile-match-leaderboard';
import { useProfileMatchGame } from '@libs/game-matchmaking-client-ts/use-profile-match-game';
import {
  matchActivity,
  matchLeaderboard,
  matchRecord,
  PROFILE_MATCH_QUERIES,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { GamesRegistryProvider } from '@libs/spaces-client-ts/games-registry-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import { createLocalSyncEngine } from '@pkgs/sync-engine-client-ts/create-local-sync-engine';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { sessionQuery } from '@pkgs/sync-engine-results-shared-ts/session-queries';
import { hashResultSnapshot } from '@pkgs/sync-engine-shared-ts/canonical';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { syncEngineLocalSchema } from '@pkgs/sync-engine-shared-ts/tables';
import type {
  QueryRequestItem,
  QueryResponse,
} from '@pkgs/sync-engine-shared-ts/v2';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush, Show } from 'solid-js';
import {
  frameFixture,
  presentationFixture,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

type Db = ReturnType<typeof SqlClientImplBunSqlite.openMemory>;

const ME = 'me';
const REGISTRY = queryRegistry(PROFILE_MATCH_QUERIES);

type ServerValues = Readonly<Record<string, unknown>>;

const POPULATED: ServerValues = {
  matchRecord: { finished: 12, won: 7, drawn: 2 },
  matchActivity: {
    recent: [
      {
        id: 'g1',
        gameId: null,
        result: 'won',
        startedAt: '2026-11-30T07:00:00Z',
      },
      {
        id: 'g2',
        gameId: null,
        result: 'lost',
        startedAt: '2026-11-29T07:00:00Z',
      },
    ],
  },
  matchLeaderboard: {
    overall: {
      entries: [{ person: ME, wins: 7, games: 12, rank: 1 }],
      total: 1,
    },
    games: [],
  },
};

const EMPTY: ServerValues = {
  matchRecord: { finished: 0, won: 0, drawn: 0 },
  matchActivity: { recent: [] },
  matchLeaderboard: { overall: { entries: [], total: 0 }, games: [] },
};

function okResponse(value: unknown, checkpoint: string): QueryResponse {
  const result = {
    value,
    sources: ['chess_multiplayer_games'],
    sourceAsOf: null,
    period: null,
  };
  return { status: 'ok', checkpoint, hash: hashResultSnapshot(result), result };
}

function openEngine(
  db: Db,
  postQueries: (
    requests: readonly QueryRequestItem[]
  ) => Promise<readonly QueryResponse[]>
): Promise<SyncEngine> {
  return new Promise<SyncEngine>((resolve) => {
    const time = createHarnessClock({ startMs: Date.UTC(2026, 11, 1) });
    resolve(
      createLocalSyncEngine({
        db,
        localSchema: {
          domainSchema: syncEngineLocalSchema,
          cacheTableNames: [],
        },
        mutationRegistry: {},
        getMutationEnv: () => ({
          actorId: ME,
          deviceId: 'device',
          accountId: ME,
          isAnon: false,
          now: () => new Date(time.clock.now()),
          createId: () => 'id',
        }),
        getClientId: () => 'device',
        sessionQueries: [
          sessionQuery(matchRecord, { userId: ME }),
          sessionQuery(matchActivity, { userId: ME }),
          sessionQuery(matchLeaderboard, { userId: ME }),
        ],
        postQueries,
        postMutations: () =>
          Promise.resolve({
            ok: true,
            serverTimeMs: 0,
            verdicts: [],
            ackSeq: 0,
          }),
        isAuthRevoked: () => false,
        deleteDatabase: () => Promise.resolve(undefined),
        now: time.clock.now,
        timers: time.timers,
        createId: () => 'id',
        reconcileIntervalMs: 0,
        enableMutationUpload: false,
        queryRegistry: REGISTRY,
      })
    );
  });
}

async function downloadOnce(db: Db, values: ServerValues): Promise<void> {
  const engine = await openEngine(
    db,
    (requests) =>
      new Promise((resolve) => {
        resolve(
          requests.map(({ name }, index) =>
            okResponse(values[name], String(index + 1).padStart(4, '0'))
          )
        );
      })
  );
  await engine.connect();
  await engine.waitForFirstSync();
  await engine.disconnect();
}

function mountLeaderboard(
  engine: SyncEngine,
  games: ReturnType<typeof mode>[] = []
) {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <SyncEngineProvider value={engine}>
          <GamesRegistryProvider value={games}>
            <Show when={games.length > 0}>
              <ModeRatings />
            </Show>
            <SyncedMatchLeaderboard userId={ME} />
          </GamesRegistryProvider>
        </SyncEngineProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

async function chooseSpeed(speed: string) {
  fireEvent.click(
    screen.getByRole('button', { name: /^Choose leaderboard speed(?: .+)?$/ })
  );
  fireEvent.click(screen.getByRole('option', { name: speed }));
  await settle();
}

function mode(players: number, name = 'Fleet') {
  const id = `fleet-${players}`;
  return {
    id,
    players,
    bots: false,
    title: `Fleet for ${players}`,
    mode: { game: 'Fleet', name: `${players} players` },
    presentation: {
      ...presentationFixture(frameFixture()),
      id,
      name: () => name,
    },
    MainMenu: () => null,
  };
}

function ModeRatings() {
  const describeGame = useProfileMatchGame();
  return (
    <MultiplayerRatingsView
      modeName={describeGame('fleet-3').modeName}
      ratings={[{ pool: 'blitz', rating: 1530, games: 15 }]}
    />
  );
}

test('same-name modes have distinct leaderboard choices, speed requests and ratings headings', async () => {
  const games = [mode(2), mode(3), mode(4), mode(5, 'Fleet Classic')];
  const requests: unknown[] = [];
  const overall = {
    entries: [{ person: ME, wins: 2, games: 3, rank: 1 }],
    total: 2,
  };
  const board = {
    overall,
    games: games.map(({ id }) => ({
      id,
      ...overall,
      speeds: ['blitz', 'daily'],
    })),
  };
  const engine = await openEngine(
    SqlClientImplBunSqlite.openMemory(),
    (batch) =>
      new Promise((resolve) => {
        resolve(
          batch.map(({ name, params }) => {
            if (name !== 'matchLeaderboard')
              return okResponse(EMPTY[name], '0001');
            const filter = params['filter'];
            if (!filter) return okResponse(board, '0002');
            requests.push(filter);
            return okResponse({ overall, filter, games: [] }, '0003');
          })
        );
      })
  );
  const view = mountLeaderboard(engine, games);
  try {
    await engine.connect();
    await engine.waitForFirstSync();
    await settle();
    expect(view.getByText('Your ratings · Fleet · 3 players')).toBeVisible();
    for (const { id, players } of games) {
      fireEvent.click(
        screen.getByRole('button', {
          name: /^Choose leaderboard game(?: .+)?$/,
        })
      );
      const name =
        players === 5 ? 'Fleet Classic' : `Fleet · ${players} players`;
      fireEvent.click(screen.getByRole('option', { name }));
      expect(
        view.getByTestId('profile-leaderboard-speed').textContent
      ).toContain('All speeds');
      await chooseSpeed('Blitz');
      expect(requests.at(-1)).toEqual({ gameId: id, speed: 'blitz' });
    }
  } finally {
    await engine.disconnect();
  }
});

test('one game offers speeds on demand and a mismatched response cannot show another speed’s results', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const requests: unknown[] = [];
  const overall = {
    entries: [{ person: ME, wins: 7, games: 12, rank: 1 }],
    total: 2,
  };
  const board = {
    overall,
    games: [{ ...overall, id: 'game-a', speeds: ['blitz', 'rapid'] }],
  };
  const blitz = {
    filter: { gameId: 'game-a', speed: 'blitz' },
    overall: {
      entries: [{ person: ME, rank: 2, wins: 1, games: 4 }],
      total: 2,
    },
    games: [],
  };
  const engine = await openEngine(
    db,
    (batch) =>
      new Promise((resolve) => {
        resolve(
          batch.map(({ name, params }) => {
            if (name !== 'matchLeaderboard')
              return okResponse(EMPTY[name], '0001');
            if (!params['filter']) return okResponse(board, '0002');
            requests.push(params);
            return okResponse(blitz, '0003');
          })
        );
      })
  );
  const view = mountLeaderboard(engine);
  try {
    await engine.connect();
    await engine.waitForFirstSync();
    await settle();
    expect(requests).toEqual([]);
    expect(view.getByText(/#1 of 2/).textContent).toContain('12 matches');
    await chooseSpeed('Blitz');
    expect(requests).toContainEqual({ userId: ME, filter: blitz.filter });
    expect(view.getByText(/#2 of 2/).textContent).toContain('4 matches');
    await chooseSpeed('Rapid');
    expect(requests).toContainEqual({
      userId: ME,
      filter: { gameId: 'game-a', speed: 'rapid' },
    });
    expect(view.queryByText(/#2 of 2/)).toBeNull();
    expect(view.queryByText(/#1 of 2/)).toBeNull();
    await chooseSpeed('All speeds');
    expect(view.getByText(/#1 of 2/).textContent).toContain('12 matches');
  } finally {
    await engine.disconnect();
  }
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 300; turn += 1) {
    await Promise.resolve();
    flush();
  }
}

const WAITING_INDICATORS =
  '[aria-busy="true"], [role="status"], [data-component="LoadingState"], [data-component="Spinner"]';

function revealDelayed(indicator: Element): boolean {
  return (
    indicator.closest('.loadingReveal') !== null ||
    indicator.querySelector('.loadingReveal') !== null
  );
}

async function renderWhileOffline(db: Db) {
  const engine = await openEngine(
    db,
    () => new Promise<never>(() => undefined)
  );
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SyncEngineProvider value={engine}>
          <Observation subject="sequence">
            <SyncedMatchActivity userId={ME} />
            <SyncedMatchLeaderboard userId={ME} />
          </Observation>
        </SyncEngineProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const sightings: string[] = [];
  const watch = (): void => {
    for (const found of view.container.querySelectorAll(WAITING_INDICATORS))
      if (!revealDelayed(found)) sightings.push(found.outerHTML.slice(0, 80));
  };
  const observer = new MutationObserver(watch);
  observer.observe(view.container, {
    subtree: true,
    childList: true,
    attributes: true,
  });
  await engine.connect();
  await settle();
  watch();
  observer.disconnect();
  return { view, sightings, engine };
}

test('a cached populated record and leaderboard render with the network hanging, and never show a waiting state', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await downloadOnce(db, POPULATED);
  const { view, sightings, engine } = await renderWhileOffline(db);
  expect(view.getByTestId('profile-matches-finished').textContent).toContain(
    '12'
  );
  expect(view.getByTestId('profile-matches-won').textContent).toContain('7');
  expect(view.getByTestId('profile-match-activity-feed')).toBeDefined();
  expect(view.getByTestId(`profile-standing-${ME}`).textContent).toContain(
    'You'
  );
  expect(sightings).toEqual([]);
  await engine.disconnect();
});

test('a cached confirmed-empty record renders its empty states, not a loader and not a missing card', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  await downloadOnce(db, EMPTY);
  const { view, sightings, engine } = await renderWhileOffline(db);
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
  expect(view.getByTestId('profile-match-activity-empty')).toBeDefined();
  expect(view.getByTestId('profile-leaderboard-empty')).toBeDefined();
  expect(sightings).toEqual([]);
  await engine.disconnect();
});

test('a result never downloaded shows a stable downloading state instead of zeros or an empty board', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const { view, engine } = await renderWhileOffline(db);
  expect(view.queryByTestId('profile-matches-finished')).toBeNull();
  expect(view.queryByTestId('profile-match-activity-empty')).toBeNull();
  expect(view.queryByTestId('profile-leaderboard-empty')).toBeNull();
  expect(view.getByTestId('profile-match-leaderboard')).toBeDefined();
  await engine.disconnect();
});
