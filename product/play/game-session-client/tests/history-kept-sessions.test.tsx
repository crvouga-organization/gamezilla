import { afterEach, expect, spyOn, test } from 'bun:test';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import sql, { bulk } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import * as user from '@product/auth-client/use-current-user';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { keptSessionId } from '@product/game-session-app-module-shared/finished-sessions';
import {
  FINISHED_SESSIONS_PAGE,
  FINISHED_SESSIONS_START,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import {
  useDeviceGameRecords,
  useGameRecords,
} from '@product/game-session-client/use-game-records';
import { GameSessionHandsAttr } from '@product/game-session-shared/game-session-hands';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';
import * as place from '@product/spaces-client/space-room-context';
import * as room from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { readingFrom } from './history-sql';
import { fixtureRules, turns } from './review-fixture';

afterEach(cleanup);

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
  readonly deviceOnly?: boolean;
  readonly kept?: Readonly<Record<string, readonly GameSession[]>>;
  readonly here?: readonly GameSession[];
  readonly server?: 'answers' | 'silent' | 'offline';
  readonly storage?: KvImplInMemory;
};

async function openHistoryIn(space: string, setting: Setting = {}) {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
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
  const opened: ReturnType<typeof useGameRecords>[] = [];
  function Probe() {
    const records = setting.deviceOnly ? useDeviceGameRecords : useGameRecords;
    opened.push(records(() => fixtureRules.id));
    return null;
  }
  render(() => (
    <KvProvider value={setting.storage ?? new KvImplInMemory()}>
      <SyncEngineProvider value={answering}>
        <TurnGamesProvider rules={turns} presentations={[]}>
          <Probe />
        </TurnGamesProvider>
      </SyncEngineProvider>
    </KvProvider>
  ));
  for (const spy of spies) spy.mockRestore();
  const [history] = opened;
  if (history === undefined) throw new Error('History did not open');
  flush();
  await settled();
  return { history, asked, settled, ids: () => ids(history) };
}

const ids = (history: ReturnType<typeof useGameRecords>) =>
  history.records().map((record) => record.id);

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

test('a game saved in its own space is saved in every history', async () => {
  const storage = new KvImplInMemory();
  const game = won('there', 1);
  const first = await openHistoryIn('kitchen', { here: [game], storage });
  const [played] = first.history.records();
  if (played === undefined) throw new Error('The game is not in history');
  first.history.bookmarks.replay(played).toggle();
  flush();
  await first.settled();
  const second = await openHistoryIn('garden', {
    kept: { kitchen: [game] },
    storage,
  });
  await second.settled();
  expect(second.history.records().map(second.history.bookmarks.has)).toEqual([
    true,
  ]);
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
