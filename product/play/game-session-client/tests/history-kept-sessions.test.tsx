import { afterEach, expect, onTestFinished, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ClipboardProvider } from '@platform/device-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import sql, { bulk } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import * as user from '@product/auth-client/use-current-user';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { keptSessionId } from '@product/game-session-app-module-shared/finished-sessions';
import {
  FINISHED_SESSIONS_PAGE,
  FINISHED_SESSIONS_START,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { GameHistory } from '@product/game-session-client/game-history';
import {
  useDeviceGameRecords,
  useGameRecords,
} from '@product/game-session-client/use-game-records';
import { GameSessionHandsAttr } from '@product/game-session-shared/game-session-hands';
import {
  BOT_GAME_SESSION_SIDE,
  type GameSession,
  GameSessionsAttr,
  LOCAL_GAME_SESSION_SIDE,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { openConformanceDb } from '@product/permissions-shared/world';
import * as place from '@product/spaces-client/space-room-context';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import * as decision from '@product/spaces-client/use-space-decision';
import * as room from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { fixturePresentation } from './frame-pending-status-fixture';
import { readingFrom } from './history-sql';
import { fixtureRules, turns } from './review-fixture';

afterEach(cleanup);

const cooperative = (position: string) => position === 'fixture:team';
const cooperativeTurns = createTurnGames([
  { rules: { ...fixtureRules, cooperative }, capabilities: {} },
]);
const threeSeats = createTurnGames([
  {
    rules: { ...fixtureRules, sides: ['white', 'black', 'red'] },
    capabilities: {},
  },
]);
const presentations = [
  {
    ...fixturePresentation,
    teamResultLabel: (position: string) =>
      cooperative(position) ? 'Team result' : undefined,
  },
];

function won(id: string, endedAt: number): GameSession {
  return {
    ...newGameSession({ id, creator: 'alice', position: 'fixture:end' }),
    black: { kind: 'person', person: 'bob' },
    status: 'completed',
    outcome: 'white wins by finish',
    endedAt,
  };
}

async function keep(
  db: SyncEngine['db'],
  spaceId: string,
  games: readonly GameSession[]
) {
  await db.run(sql`INSERT INTO game_finished_sessions
    (id, space_id, game_id, white_id, black_id, ended_at, record)
    VALUES ${bulk(
      games.map((game) => [
        keptSessionId(spaceId, game),
        spaceId,
        fixtureRules.id,
        game.white.person,
        game.black.person,
        new Date(game.endedAt ?? 0).toISOString(),
        JSON.stringify(game),
      ])
    )}`);
}

type Setting = {
  readonly rules?: typeof turns;
  readonly deviceOnly?: boolean;
  readonly kept?: Readonly<Record<string, readonly GameSession[]>>;
  readonly here?: readonly GameSession[];
  readonly server?: 'answers' | 'silent' | 'offline';
  readonly storage?: KvImplInMemory;
};

async function mountHistoryIn(
  space: string,
  setting: Setting,
  content: () => JSX.Element
) {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  onTestFinished(() => db.disconnect());
  const rules = setting.rules ?? turns;
  for (const [spaceId, games] of Object.entries(setting.kept ?? {}))
    await keep(db, spaceId, games);
  const { engine, settled } = readingFrom(db);
  const asked: unknown[] = [];
  const server = setting.server ?? 'answers';
  const status = { ...INITIAL_SYNC_STATUS, online: server !== 'offline' };
  const answering: SyncEngine = {
    ...engine,
    status: { getSnapshot: () => status, subscribe: () => () => undefined },
    subscribeQueries: (specs) => {
      asked.push(...specs);
      return {
        ready:
          server === 'answers' ? Promise.resolve(true) : new Promise(() => {}),
        unsubscribe: () => undefined,
      };
    },
  };
  const spies = [
    spyOn(decision, 'useSpaceDecision').mockReturnValue(() => ({
      allowed: true,
      policyVersion: 'test',
    })),
    spyOn(user, 'useMyId').mockReturnValue(() => 'alice'),
    spyOn(place, 'useSpaceRoomSessionId').mockReturnValue(() => space),
    spyOn(room, 'useSpaceRoomSelector').mockImplementation(
      (read) => () =>
        read({
          ...GameSessionsAttr({
            history: [...(setting.here ?? [])],
            current: null,
          }),
          ...GameSessionHandsAttr({ here: { hands: { white: 'mine' } } }),
        })
    ),
  ];
  try {
    renderWithI18n(() => (
      <KvProvider value={setting.storage ?? new KvImplInMemory()}>
        <SyncEngineProvider value={answering}>
          <TurnGamesProvider rules={rules} presentations={presentations}>
            {content()}
          </TurnGamesProvider>
        </SyncEngineProvider>
      </KvProvider>
    ));
    flush();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return { db, asked, settled };
}

async function openHistoryIn(space: string, setting: Setting = {}) {
  const opened: ReturnType<typeof useGameRecords>[] = [];
  function Probe() {
    const records = setting.deviceOnly ? useDeviceGameRecords : useGameRecords;
    opened.push(records(() => fixtureRules.id));
    return null;
  }
  const { asked, settled } = await mountHistoryIn(space, setting, Probe);
  const [history] = opened;
  if (history === undefined) throw new Error('History did not open');
  flush();
  await settled();
  return { history, asked, settled, ids: () => ids(history) };
}

const ids = (history: ReturnType<typeof useGameRecords>) =>
  history.records().map((record) => record.id);

async function showHistory(setting: Setting & { matches?: number }) {
  const phone = { width: 390, height: 844 };
  const time = createHarnessClock();
  const { db, settled } = await mountHistoryIn('garden', setting, () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={phone} collection={phone}>
        <ModerationProvider rules={shippedModerationRules()}>
          <SpacesNavProvider>
            <ClipboardProvider value={{ writeText: () => Promise.resolve() }}>
              <GameHistory gameId={fixtureRules.id} onBack={() => undefined} />
            </ClipboardProvider>
          </SpacesNavProvider>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  await db.run(
    sql`CREATE TABLE profile (id TEXT PRIMARY KEY, created_at TEXT, username TEXT, username_changed_at TEXT, avatar_config TEXT, account_kind TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO profile (id, username) VALUES ('bob', 'BrightKiwi505')`
  );
  if (setting.matches) await addMatches(db, setting.matches);
  const refresh = async () => {
    await settled();
    time.clock.advance(100);
    flush();
    await settled();
  };
  await refresh();
  return refresh;
}

function click(element: Element) {
  fireEvent.click(element);
  flush();
}

const totals = () => screen.getByTestId('game-history-statistics');
const more = () => screen.getByTestId('game-history-load-more');

async function addMatches(db: SyncEngine['db'], count: number) {
  const matches = Array.from({ length: count }, (_, i) => i);
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id,white_id,black_id,fen,pgn,revision,outcome,updated_at,white_rating_diff)
    VALUES ${bulk(
      matches.map((i) => [
        'match-' + i,
        'alice',
        'bob',
        'fixture:end',
        '',
        1,
        'draw',
        new Date(i).toISOString(),
        i === 0 ? 0 : null,
      ])
    )}`);
}

function recentGames(pages = 1) {
  return Array.from({ length: FINISHED_SESSIONS_PAGE * pages }, (_, i) =>
    won('game-' + i, i + 2)
  );
}

test('With takebacks and Rated each advance only their own history', async () => {
  const refresh = await showHistory({
    matches: 101,
    here: [{ ...won('newer', 102), rewound: true }],
    kept: {
      kitchen: [...recentGames(2), { ...won('older', 1), rewound: true }],
    },
  });
  click(screen.getByTestId('history-filters'));
  expect(screen.queryByText('With bots')).toBeNull();
  expect(screen.queryByText('On this device')).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Team' })).toBeNull();
  click(screen.getByText('With takebacks'));
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(1);
  click(more());
  expect(more()).toBeDisabled();
  await refresh();
  expect(totals()).toHaveAttribute('data-wins', '1');
  click(screen.getByText('Rated'));
  expect(totals()).toHaveAttribute('data-draws', '0');
  click(more());
  await refresh();
  expect(totals()).toHaveAttribute('data-draws', '1');
  expect(screen.queryByTestId('game-history-load-more')).toBeNull();
  click(screen.getByText('With takebacks'));
  expect(totals()).toHaveAttribute('data-wins', '1');
  click(more());
  await refresh();
  expect(screen.getAllByTestId('game-history-record')).toHaveLength(2);
  expect(totals()).toHaveAttribute('data-wins', '2');
  expect(screen.queryByTestId('game-history-load-more')).toBeNull();
});

test.each([
  { type: 'With takebacks', mark: 'Takeback used', extra: { rewound: true } },
  { type: 'With bots', mark: 'Bot', extra: { red: BOT_GAME_SESSION_SIDE } },
  {
    type: 'On this device',
    mark: 'Player on this device',
    extra: { red: LOCAL_GAME_SESSION_SIDE },
  },
  { type: 'People only', mark: 'BrightKiwi505', extra: {} },
] as const)(
  '$type reaches an older loss after a page without one, even after reset',
  async ({ type, mark, extra }) => {
    const games = recentGames();
    const older: GameSession = {
      ...won('older', 1),
      ...extra,
      sides: 'red' in extra ? ['white', 'black', 'red'] : ['white', 'black'],
      outcome: 'black wins by finish',
    };
    const here =
      type === 'People only'
        ? [{ ...won('bot', 102), black: BOT_GAME_SESSION_SIDE }]
        : [];
    const refresh = await showHistory({
      here,
      rules: older.sides.length > 2 ? threeSeats : turns,
      kept: { kitchen: [older, ...games] },
    });
    click(screen.getByTestId('history-filters'));
    click(screen.getByText(type));
    click(screen.getByRole('radio', { name: /^Lost/ }));
    expect(screen.queryByTestId('game-history-record')).toBeNull();
    expect(screen.queryByText('No matching games')).toBeNull();
    expect(screen.getByText('No matches in loaded games')).toBeVisible();
    expect(totals()).toHaveAttribute('data-losses', '0');
    click(more());
    await refresh();
    expect(screen.getByTestId('game-history-record')).toHaveTextContent(mark);
    expect(totals()).toHaveAttribute('data-losses', '1');
    expect(screen.queryByTestId('game-history-load-more')).toBeNull();
    click(screen.getByRole('radio', { name: /^Draws/ }));
    expect(screen.getByText('No matching games')).toBeVisible();
    click(screen.getByText('All games'));
    click(screen.getByRole('radio', { name: 'All' }));
    expect(totals()).toHaveAttribute(
      'data-wins',
      String(games.length + here.length)
    );
    click(screen.getByText(type));
    click(screen.getByRole('radio', { name: /^Lost/ }));
    await refresh();
    expect(screen.getByTestId('game-history-record')).toHaveTextContent(mark);
  }
);

test('a cooperative game can have its first Team result on an older page', async () => {
  const team = { ...won('together', 1), fen: 'fixture:team', outcome: 'draw' };
  const draw = { ...won('draw', 0), outcome: 'draw' };
  const refresh = await showHistory({
    rules: cooperativeTurns,
    kept: { kitchen: [...recentGames(), team, draw] },
  });
  click(screen.getByRole('radio', { name: 'Team' }));
  expect(screen.queryByTestId('game-history-filter-empty')).toBeNull();
  click(more());
  await refresh();
  expect(screen.getByTestId('game-history-record')).toHaveTextContent(
    'Team result'
  );
  expect(totals()).toHaveAttribute('data-draws', '1');
  click(screen.getByRole('radio', { name: /^Draws/ }));
  expect(screen.getByTestId('game-history-outcome')).toHaveTextContent('Draw');
  click(screen.getByRole('radio', { name: /^Won/ }));
  expect(totals()).toHaveAttribute('data-wins', String(FINISHED_SESSIONS_PAGE));
});

test('a saved bot opponent retains the selected level when opening the game', async () => {
  const rules = createTurnGames([
    {
      rules: { ...fixtureRules, sides: ['white', 'black', 'red'] },
      capabilities: {
        'vs-bot': { bots: { difficulties: ['easy', 'medium', 'hard'] } },
      },
    },
  ]);
  const game = won('practice', 1);
  game.sides = ['white', 'black', 'red'];
  game.red = BOT_GAME_SESSION_SIDE;
  game.difficulty.red = 'hard';
  const refresh = await showHistory({ rules, kept: { kitchen: [game] } });
  const row = screen.getByTestId('game-history-record');
  expect(row).toHaveTextContent('Bot (hard)');
  const viewer = spyOn(user, 'useMyId').mockReturnValue(() => 'alice');
  onTestFinished(() => viewer.mockRestore());
  click(row);
  await refresh();
  expect(screen.queryByTestId('game-history-record')).toBeNull();
  expect(screen.getByRole('heading', { name: /Bot \(hard\)/ })).toBeVisible();
});

test('a victory over a friend is in the history of every other space', async () => {
  const { history, asked } = await openHistoryIn('garden', {
    kept: { kitchen: [won('there', 1)] },
    here: [won('here', 2)],
  });
  expect(history.records()).toMatchObject([
    { id: 'here', hand: 'mine', result: 'won' },
    { id: 'there', spaceId: 'kitchen', result: 'won', winners: ['white'] },
  ]);
  expect(history.isLoading()).toBe(false);
  expect(history.hasMore()).toBe(false);
  expect(asked).toEqual([
    {
      name: 'finishedGameSessions',
      params: { gameId: 'fixture', ...FINISHED_SESSIONS_START },
    },
  ]);
});

test('a game the space still holds is listed once, with the hand only the space knows', async () => {
  const { history } = await openHistoryIn('garden', {
    kept: { garden: [won('here', 1)] },
    here: [won('here', 1)],
  });
  expect(history.records()).toHaveLength(1);
  expect(history.records()).toMatchObject([{ id: 'here', hand: 'mine' }]);
});

test('older games arrive a page at a time and the ones shown stay', async () => {
  const total = FINISHED_SESSIONS_PAGE + 5;
  const { history, asked, settled, ids } = await openHistoryIn('garden', {
    kept: {
      kitchen: Array.from({ length: total }, (_, index) =>
        won(`game-${index}`, index)
      ),
    },
  });
  expect(ids()).toHaveLength(FINISHED_SESSIONS_PAGE);
  expect(ids()[0]).toBe(`game-${total - 1}`);
  expect(history.hasMore()).toBe(true);
  history.loadMore();
  flush();
  expect(ids()).toHaveLength(FINISHED_SESSIONS_PAGE);
  expect(history.isLoading()).toBe(true);
  expect(history.hasMore()).toBe(true);
  await settled();
  expect(ids()).toHaveLength(total);
  expect(history.hasMore()).toBe(false);
  expect(asked.at(-1)).toMatchObject({
    params: {
      beforeAt: new Date(total - FINISHED_SESSIONS_PAGE).toISOString(),
      beforeId: `kitchen:game-${total - FINISHED_SESSIONS_PAGE}`,
    },
  });
});

test('history waits for the server before saying there are no games, but not without a connection', async () => {
  const waiting = await openHistoryIn('garden', { server: 'silent' });
  expect(waiting.history.isLoading()).toBe(true);
  const alone = await openHistoryIn('garden', { server: 'offline' });
  expect(alone.history.isLoading()).toBe(false);
});

async function saveInKitchen(game: GameSession) {
  const storage = new KvImplInMemory();
  const first = await openHistoryIn('kitchen', { here: [game], storage });
  const [played] = first.history.records();
  if (played === undefined) throw new Error('The game is not in history');
  first.history.bookmarks.replay(played).toggle();
  flush();
  await first.settled();
  return storage;
}

test('a game saved in its own space is saved in every history', async () => {
  const game = won('there', 1);
  const storage = await saveInKitchen(game);
  const second = await openHistoryIn('garden', {
    kept: { kitchen: [game] },
    storage,
  });
  await second.settled();
  expect(second.history.records().map(second.history.bookmarks.has)).toEqual([
    true,
  ]);
});

test('an empty first page of Saved keeps search and older friend games available', async () => {
  const game = {
    ...won('there', FINISHED_SESSIONS_PAGE),
    rewound: true as const,
  };
  const refresh = await showHistory({
    storage: await saveInKitchen(game),
    matches: 1,
    kept: { kitchen: [game, ...recentGames(2)] },
  });
  click(screen.getByTestId('history-filters'));
  click(screen.getByText('Rated'));
  click(screen.getByTestId('game-history-saved'));
  await refresh();
  expect(screen.queryByTestId('game-history-load-more')).toBeNull();
  expect(screen.queryByTestId('game-history-saved-empty')).toBeNull();
  expect(screen.getByText('No matching games')).toBeVisible();
  click(screen.getByText('All games'));
  expect(screen.queryByTestId('game-history-saved-empty')).toBeNull();
  expect(
    screen.getByText('Search and totals cover loaded games only.')
  ).toBeVisible();
  fireEvent.input(screen.getByLabelText('Search game history'), {
    target: { value: '@BrightKiwi505' },
  });
  flush();
  click(screen.getByText('With takebacks'));
  click(more());
  await refresh();
  expect(screen.getByTestId('game-history-record')).toHaveTextContent('Saved');
  expect(totals()).toHaveAttribute('data-wins', '1');
  expect(
    screen.queryByText('Search and totals cover loaded games only.')
  ).toBeNull();
});

test('Saved does not offer older games when there are no bookmarks', async () => {
  const refresh = await showHistory({
    kept: { kitchen: recentGames() },
  });
  click(screen.getByTestId('game-history-saved'));
  await refresh();
  expect(screen.queryByTestId('game-history-load-more')).toBeNull();
  expect(screen.getByTestId('game-history-saved-empty')).toBeVisible();
});

test('file export can read every local page without subscribing to remote history', async () => {
  const total = 2 * FINISHED_SESSIONS_PAGE + 1;
  const { history, asked, settled, ids } = await openHistoryIn('garden', {
    deviceOnly: true,
    server: 'silent',
    kept: {
      kitchen: Array.from({ length: total }, (_, i) => won('game-' + i, i)),
    },
  });
  await settled();
  await settled();
  expect(history.isLoading()).toBe(false);
  expect(history.hasMore()).toBe(false);
  expect(ids()).toHaveLength(total);
  expect(asked).toEqual([]);
});
