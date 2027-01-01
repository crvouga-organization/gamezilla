import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { createSqlWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createLocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import * as navigation from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import * as user from '@product/auth-client/use-current-user';
import { createMultiplayerLinkClient } from '@product/game-matchmaking-client/multiplayer-link-client';
import * as opening from '@product/game-matchmaking-client/use-multiplayer-link-opening';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import * as denial from '@product/permissions-client/denial-surface';
import * as permissions from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush, Loading } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import {
  frameFixture,
  presentationFixture,
} from './multiplayer-presentation-fixture';

afterEach(() => {
  mock.restore();
});

const rules = createTurnGames(
  ['fixture', 'other'].map((id) => ({
    rules: {
      id,
      recognizes: (position: string) => position.startsWith(`${id}:`),
      initial: () => `${id}:start`,
      play: () => null,
      replay: () => `${id}:start`,
      legal: () => [],
      canWin: () => true,
      moves: () => [],
    },
    capabilities: {
      history: { record: () => '' },
      matchmaking: {
        namespace: `${id}/`,
        notice: { side: (side: string) => side, ending: () => undefined },
      },
    },
  }))
);

async function seedHistory(
  db: SqlClientImplBunSqlite,
  next: string,
  outcome: string
) {
  await db.run(sql`CREATE TABLE chess_multiplayer_games (
      id TEXT, white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT, fen TEXT, pgn TEXT,
      time_control TEXT, outcome TEXT, reason TEXT, revision INTEGER, turn TEXT,
      white_ms INTEGER, black_ms INTEGER, setup_ready TEXT, updated_at TEXT, deleted_at TEXT)`);
  await db.run(
    sql`CREATE TABLE chess_multiplayer_players (owner_id TEXT, game_id TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE chess_opponent_searches (owner_id TEXT, standing TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE chess_multiplayer_hands (owner_id TEXT, game_id TEXT, hand TEXT, deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE chess_multiplayer_setups (owner_id TEXT, game_id TEXT, setup TEXT, deleted_at TEXT)`
  );
  await db.run(sql`CREATE TABLE profile (id TEXT, username TEXT, account_kind TEXT, avatar_config TEXT,
      created_at TEXT, username_changed_at TEXT, deleted_at TEXT)`);
  await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, fen, pgn, time_control, outcome, reason, revision, turn, updated_at)
      VALUES ('a', 'alice', 'bob', 'fixture:first', '', 'fixture/1d', 'white', 'resignation', 2, '', '2026-12-20'),
             ('b', 'alice', 'carol', ${`${next}:second`}, '', ${`${next}/1d`}, ${outcome}, NULL, 4, 'alice', '2026-12-21')`);
  await db.run(sql`INSERT INTO chess_multiplayer_hands VALUES
      ('bob', 'a', 'their hand', NULL), ('alice', 'b', 'new hand', NULL), ('alice', 'a', 'first hand', NULL)`);
  await db.run(sql`INSERT INTO chess_multiplayer_setups VALUES
      ('bob', 'a', 'their setup', NULL), ('alice', 'b', 'new setup', NULL), ('alice', 'a', 'first setup', NULL)`);
  await db.run(
    sql`INSERT INTO chess_multiplayer_players VALUES ('alice', 'b', NULL)`
  );
}

async function history(next: string, outcome: string) {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.connect();
    await seedHistory(db, next, outcome);
  } catch (error) {
    await db.disconnect();
    throw error;
  }
  return {
    db,
    [Symbol.asyncDispose]: () => {
      cleanup();
      return db.disconnect();
    },
  };
}

type LinkOptions = {
  online?: boolean;
  synced?: boolean;
  id?: string | null;
  guest?: boolean;
};

function localEngine(db: SqlClientImplBunSqlite, options: LinkOptions) {
  const time = createHarnessClock();
  const bus = createTableChangeBus();
  const watched: (() => boolean)[] = [];
  const { watch } = createSqlWatchRegistry({
    db,
    bus,
    timers: time.timers,
    scheduleNotify: undefined,
  });
  const status = createLocalSyncStatusStore();
  status.patch({
    online: options.online ?? true,
    hasSynced: options.synced ?? true,
  });
  const engine = fakeSyncEngine({
    db,
    watch: <T extends Record<string, unknown>>(query: Sql<T>) => {
      const subscription = watch(query);
      watched.push(subscription.getHydrated);
      return subscription;
    },
    status: status.status,
  });
  return {
    engine,
    time,
    watched,
    async waitForQueries() {
      await waitFor(() => expect(watched.every((ready) => ready())).toBe(true));
      flush();
    },
    setOnline: (online: boolean) => {
      status.patch({ online });
      flush();
    },
    refresh: () => bus.emit(['chess_multiplayer_players']),
  };
}

function linkContext(options: LinkOptions) {
  const [userId, changeUser] = createSignal('alice');
  const [result, select] = createSignal(
    options.id === null ? undefined : (options.id ?? 'a')
  );
  spyOn(user, 'useMyId').mockReturnValue(userId);
  spyOn(denial, 'useDenialView').mockReturnValue(() => {
    throw new Error('Unexpected space limit');
  });
  spyOn(permissions, 'useDecisionRead').mockImplementation((permission) => ({
    decision: () => ({
      allowed: !options.guest || permission !== PERMISSION.notificationsReceive,
      policyVersion: '',
    }),
    isLoading: () => false,
  }));
  spyOn(navigation, 'useLocalSearchParams').mockReturnValue(() => ({
    gameId: 'fixture',
    result: result(),
  }));
  const openSpace = spyOn(opening, 'useMultiplayerLinkOpening').mockReturnValue(
    {
      opening: () => ({ kind: 'opening' }),
      retry: () => undefined,
    }
  );
  return { openSpace, changeUser, select };
}

function openLink(db: SqlClientImplBunSqlite, options: LinkOptions = {}) {
  const context = linkContext(options);
  const boards: GameFrameBoardProps[] = [];
  const frame = frameFixture({
    createBoard: (props) => {
      boards.push(props);
      return { Board: () => null, actions: () => [] };
    },
  });
  const { engine, time, ...controls } = localEngine(db, options);
  const router = {
    push: mock(),
    replace: mock(),
    back: mock(),
    canGoBack: () => true,
  };
  const Route = present(
    createMultiplayerLinkClient(rules).routes[0],
    'multiplayer link'
  ).component;
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <SyncEngineProvider value={engine}>
            <KvProvider value={new KvImplInMemory()}>
              <TurnGamesProvider
                rules={rules}
                presentations={[presentationFixture(frame)]}
              >
                <Loading fallback={null}>
                  <Route />
                </Loading>
              </TurnGamesProvider>
            </KvProvider>
          </SyncEngineProvider>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { boards, router, ...controls, ...context };
}

for (const next of ['fixture', 'other']) {
  test.each(['ongoing', 'black'])(
    `opening an old result leaves a later ${next} game (%s) alone`,
    async (outcome) => {
      await using fixture = await history(next, outcome);
      const { boards, openSpace, router, waitForQueries } = openLink(
        fixture.db
      );
      const game = await screen.findByTestId('multiplayer-game');
      await waitForQueries();
      expect(game).toHaveAttribute('data-game-id', 'a');
      expect(game).toHaveAttribute('data-can-move', 'false');
      expect(screen.getByTestId('multiplayer-announcement')).toHaveTextContent(
        'You won'
      );
      expect(boards.at(-1)).toMatchObject({
        position: 'fixture:first',
        interactive: false,
        hand: 'first hand',
        setup: 'first setup',
      });
      expect(screen.queryByTestId('multiplayer-new-opponent')).toBeNull();
      expect(screen.queryByTestId('multiplayer-offer-rematch')).toBeNull();
      expect(openSpace).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
    }
  );
}

test('offline results follow the signed-in player and never reuse another player’s private data', async () => {
  await using fixture = await history('other', 'ongoing');
  const { boards, changeUser, openSpace, waitForQueries } = openLink(
    fixture.db,
    {
      online: false,
    }
  );
  await screen.findByTestId('multiplayer-game');
  expect(boards.at(-1)?.hand).toBe('first hand');
  expect(
    await screen.findByRole('button', { name: 'Open current match' })
  ).toBeVisible();
  changeUser('bob');
  flush();
  await waitForQueries();
  expect(boards.at(-1)).toMatchObject({
    hand: 'their hand',
    setup: 'their setup',
  });
  expect(
    screen.queryByRole('button', { name: 'Open current match' })
  ).toBeNull();
  changeUser('carol');
  flush();
  expect(screen.queryByTestId('multiplayer-game')).toBeNull();
  expect(
    await screen.findByText('This game result is unavailable')
  ).toBeVisible();
  expect(openSpace).not.toHaveBeenCalled();
});

test('a guest cannot open another account’s result from a saved link', async () => {
  await using fixture = await history('fixture', 'black');
  const { watched, openSpace } = openLink(fixture.db, { guest: true });
  await screen.findByText('This game result is unavailable');
  expect(watched).toEqual([]);
  expect(openSpace).not.toHaveBeenCalled();
});

test('switching offline results never fills missing private data from another game', async () => {
  await using fixture = await history('fixture', 'black');
  await fixture.db.run(
    sql`DELETE FROM chess_multiplayer_hands WHERE game_id = 'b'`
  );
  await fixture.db.run(
    sql`DELETE FROM chess_multiplayer_setups WHERE game_id = 'b'`
  );
  const { boards, select, openSpace } = openLink(fixture.db, { online: false });
  await screen.findByTestId('multiplayer-game');
  expect(boards.at(-1)?.hand).toBe('first hand');
  select('b');
  flush();
  expect(await screen.findByTestId('multiplayer-game')).toHaveAttribute(
    'data-game-id',
    'b'
  );
  expect(boards.at(-1)).toMatchObject({
    position: 'fixture:second',
    hand: null,
    setup: null,
  });
  expect(openSpace).not.toHaveBeenCalled();
});

test('absent, unfinished or deleted results never open the current board', async () => {
  await using fixture = await history('fixture', 'ongoing');
  await fixture.db.run(
    sql`UPDATE chess_multiplayer_games SET deleted_at = 'gone' WHERE id = 'a'`
  );
  const { boards, openSpace, select } = openLink(fixture.db, {
    id: 'missing',
    online: false,
  });
  await screen.findByText('This game result is unavailable');
  for (const id of ['a', 'b', '']) {
    select(id);
    flush();
    expect(
      await screen.findByText('This game result is unavailable')
    ).toBeVisible();
  }
  expect(boards).toEqual([]);
  expect(openSpace).not.toHaveBeenCalled();
});

test('a result from another game type cannot open the current space', async () => {
  await using fixture = await history('other', 'black');
  await fixture.db.run(
    sql`UPDATE chess_multiplayer_games SET time_control = NULL WHERE id = 'b'`
  );
  const { boards, openSpace } = openLink(fixture.db, { id: 'b' });
  await screen.findByText('This game result is unavailable');
  expect(boards).toEqual([]);
  expect(openSpace).not.toHaveBeenCalled();
});

test('turn notices still open the live game without looking up history', async () => {
  await using fixture = await history('fixture', 'ongoing');
  const { openSpace, watched } = openLink(fixture.db, { id: null });
  await screen.findByTestId('multiplayer-link-opening');
  expect(openSpace).toHaveBeenCalledWith('fixture');
  expect(watched).toEqual([]);
});

test('opening the latest result leaves the hosted match and rematch options one tap away', async () => {
  await using fixture = await history('fixture', 'black');
  const { openSpace, router } = openLink(fixture.db, { id: 'b' });
  expect(await screen.findByTestId('multiplayer-game')).toHaveAttribute(
    'data-game-id',
    'b'
  );
  expect(openSpace).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Open latest match' })
  );
  expect(router.push).toHaveBeenCalledWith('/fixture/multiplayer');
});

test.each(['fixture', 'other'])(
  'a stale pointer at reconnect cannot send an opened result to a later %s match',
  async (next) => {
    await using fixture = await history(next, 'ongoing');
    await fixture.db.run(
      sql`UPDATE chess_multiplayer_players SET game_id = 'a'`
    );
    const { openSpace, router, boards, refresh } = openLink(fixture.db, {
      online: true,
      synced: true,
    });
    await screen.findByTestId('multiplayer-game');
    await screen.findByRole('button', { name: 'Open latest match' });
    expect(openSpace).not.toHaveBeenCalled();
    expect(screen.getByTestId('multiplayer-game')).toHaveAttribute(
      'data-game-id',
      'a'
    );
    await fixture.db.run(
      sql`UPDATE chess_multiplayer_players SET game_id = 'b'`
    );
    refresh();
    const current = await screen.findByRole('button', {
      name: 'Open current match',
    });
    expect(screen.getByTestId('multiplayer-game')).toHaveAttribute(
      'data-game-id',
      'a'
    );
    expect(boards.at(-1)).toMatchObject({
      hand: 'first hand',
      setup: 'first setup',
    });
    expect(openSpace).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    fireEvent.click(current);
    expect(router.push).toHaveBeenCalledWith(`/${next}/multiplayer`);
  }
);

test.each([false, true])(
  'successive result IDs on one route stay exact across connection changes (starts online %s)',
  async (online) => {
    await using fixture = await history('fixture', 'black');
    const { boards, openSpace, router, select, setOnline } = openLink(
      fixture.db,
      {
        online,
      }
    );
    await screen.findByTestId('multiplayer-game');
    setOnline(!online);
    select('b');
    flush();
    await waitFor(() =>
      expect(boards.at(-1)).toMatchObject({
        position: 'fixture:second',
        hand: 'new hand',
      })
    );
    setOnline(online);
    expect(screen.getByTestId('multiplayer-game')).toHaveAttribute(
      'data-game-id',
      'b'
    );
    select('a');
    flush();
    await waitFor(() =>
      expect(boards.at(-1)).toMatchObject({
        position: 'fixture:first',
        hand: 'first hand',
      })
    );
    expect(openSpace).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  }
);

test.each(['waiting', 'offline', 'before sync'])(
  'a current result is read-only when %s',
  async (state) => {
    await using fixture = await history('fixture', 'black');
    if (state === 'waiting')
      await fixture.db.run(
        sql`INSERT INTO chess_opponent_searches VALUES ('alice', 'waiting', NULL)`
      );
    const { openSpace, waitForQueries } = openLink(fixture.db, {
      id: 'b',
      online: state !== 'offline',
      synced: state !== 'before sync',
    });
    expect(await screen.findByTestId('multiplayer-game')).toHaveAttribute(
      'data-game-id',
      'b'
    );
    await waitForQueries();
    expect(openSpace).not.toHaveBeenCalled();
    if (state === 'waiting')
      expect(
        screen.queryByRole('button', { name: 'Open latest match' })
      ).toBeNull();
  }
);
