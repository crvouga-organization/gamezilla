import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { MultiplayerRatingsView } from '@product/game-matchmaking-client/multiplayer-ratings-view';
import { ProfileHeadToHead } from '@product/game-matchmaking-client/profile-head-to-head';
import { SyncedMatchActivity } from '@product/game-matchmaking-client/profile-match-activity';
import { SyncedMatchLeaderboard } from '@product/game-matchmaking-client/profile-match-leaderboard';
import { useProfileMatchGame } from '@product/game-matchmaking-client/use-profile-match-game';
import { GameOutlinesContext } from '@product/spaces-client/game-registry-source';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  presentationFixture,
} from './multiplayer-presentation-fixture';
import {
  type Db,
  ME,
  okResponse,
  openEngine,
  PROFILE_OPENED_QUERIES,
  settle,
} from './result-engine';

afterEach(cleanup);

type ServerValues = Readonly<Record<string, unknown>>;

const POPULATED: ServerValues = {
  matchRecord: { finished: 10, won: 6, drawn: 2 },
  matchKeptRecord: { finished: 2, won: 1, drawn: 0 },
  matchKeptActivity: { recent: [] },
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
  matchKeptRecord: { finished: 0, won: 0, drawn: 0 },
  matchActivity: { recent: [] },
  matchKeptActivity: { recent: [] },
  matchLeaderboard: { overall: { entries: [], total: 0 }, games: [] },
};

async function downloadOnce(db: Db, values: ServerValues): Promise<void> {
  const engine = await openEngine(
    db,
    async (requests) =>
      requests.map(({ name }, index) =>
        okResponse(values[name], `${String(index + 1)}`.padStart(4, '0'))
      ),
    PROFILE_OPENED_QUERIES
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
            {games.length > 0 && <ModeRatings />}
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
  const id = 'fleet-' + players;
  return {
    id,
    players,
    bots: false,
    title: 'Fleet for ' + players,
    mode: { game: 'Fleet', name: players + ' players' },
    presentation: {
      ...presentationFixture(frameFixture()),
      id,
      name: () => name,
    },
    MainMenu: () => null,
  };
}

function GameNames(props: { readonly ids: readonly string[] }) {
  const describeGame = useProfileMatchGame();
  return <>{props.ids.map((id) => describeGame(id).name).join(', ')}</>;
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
    async (batch) =>
      batch.map(({ name, params }) => {
        if (name !== 'matchLeaderboard') return okResponse(EMPTY[name], '0001');
        const filter = params['filter'];
        if (!filter) return okResponse(board, '0002');
        requests.push(filter);
        return okResponse({ overall, filter, games: [] }, '0003');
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
  const engine = await openEngine(db, async (batch) =>
    batch.map(({ name, params }) => {
      if (name !== 'matchLeaderboard') return okResponse(EMPTY[name], '0001');
      if (!params['filter']) return okResponse(board, '0002');
      requests.push(params);
      return okResponse(blitz, '0003');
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

test('the record with a friend is asked for by their profile and stays readable offline', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const asked: unknown[] = [];
  const record = {
    countedUntil: null,
    games: [{ gameId: 'fleet-2', played: 3, won: 2, lost: 1, drawn: 0 }],
  };
  const open = async (engine: SyncEngine) => {
    const view = renderWithI18n(() => (
      <SyncEngineProvider value={engine}>
        <GamesRegistryProvider value={[mode(2)]}>
          <ProfileHeadToHead userId="morgan" />
        </GamesRegistryProvider>
      </SyncEngineProvider>
    ));
    await engine.connect();
    await settle();
    const figures = view.getByTestId('profile-head-to-head-record').textContent;
    const line = view.getByTestId('profile-head-to-head-line').textContent;
    await engine.disconnect();
    cleanup();
    return { figures, line };
  };
  const online = await openEngine(db, async (batch) =>
    batch.map(({ name, params }) => {
      if (name !== 'headToHead') return okResponse(EMPTY[name], '0001');
      asked.push(params);
      return okResponse(record, '0002');
    })
  );
  const card = {
    figures: 'You won2They won1Draws0',
    line: '3 games together: Fleet 2–1',
  };
  expect(await open(online)).toEqual(card);
  expect(asked).toContainEqual({ userId: 'morgan' });
  const offline = await openEngine(db, () => new Promise<never>(() => {}));
  expect(await open(offline)).toEqual(card);
});

test('a profile names a game before the code of any game is downloaded', async () => {
  const outlines = [{ id: 'fleet-2', title: 'Fleet Duel', bots: false }];
  const [downloaded, setDownloaded] = createSignal<ReturnType<typeof mode>[]>(
    []
  );
  const view = renderWithI18n(() => (
    <GameOutlinesContext value={outlines}>
      <GamesRegistryProvider value={downloaded()}>
        <GameNames ids={['fleet-2', 'retired-game']} />
      </GamesRegistryProvider>
    </GameOutlinesContext>
  ));
  expect(view.container.textContent).toBe('Fleet Duel, Matched game');
  setDownloaded([mode(2)]);
  flush();
  expect(view.container.textContent).toBe('Fleet, Matched game');
});
