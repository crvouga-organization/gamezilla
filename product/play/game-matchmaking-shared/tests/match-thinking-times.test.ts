import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { eraseFairPlay } from '@product/game-matchmaking-shared/account-privacy';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  endMultiplayerGame,
  type MultiplayerGame,
} from '@product/game-matchmaking-shared/game-state';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const GAME_ID = 'rated-match';
const PLIES = 60;

const held: { db?: Awaited<ReturnType<typeof openConformanceDb>> } = {};
const db = () => present(held.db, 'the database of this test');

const turnTimes = Array.from({ length: PLIES - 2 }, (_, index) => {
  const ply = index + 3;
  return ply % 2 === 1
    ? `${ply},white,${6_000 + (ply % 5) * 100},400000;`
    : `${ply},black,${ply % 4 === 0 ? 700 : 15_000},400000;`;
});

beforeEach(async () => {
  held.db = await openConformanceDb([...MULTIPLAYER_TABLES, matchmakingOwners]);
  await reconcileOutbox(db());
});

afterEach(async () => {
  await held.db?.disconnect();
});

async function ongoing(
  stored: { readonly turnTimes: string | null; readonly stakes?: string } = {
    turnTimes: turnTimes.join(''),
  }
): Promise<MultiplayerGame> {
  await seedMultiplayerGame(db(), {
    id: GAME_ID,
    white_id: 'alice',
    black_id: 'bob',
    fen: `open:${PLIES}`,
    revision: PLIES,
    turn: 'alice',
    outcome: 'ongoing',
    time_control: '10+0',
    white_ms: 400_000,
    black_ms: 400_000,
    clock_at_ms: 0,
  });
  await db().run(sql`UPDATE chess_multiplayer_games
    SET stakes = ${stored.stakes ?? 'rated'}, turn_times = ${stored.turnTimes}`);
  const repository = new MultiplayerGameRepository(db());
  return present(await repository.byId(GAME_ID), 'the stored match');
}

function counted(tx: SqlTx, statements: string[]): SqlTx {
  return {
    query: (q) => {
      statements.push(q.sql);
      return tx.query(q);
    },
    run: (q) => {
      statements.push(q.sql);
      return tx.run(q);
    },
  };
}

async function finish(
  before: MultiplayerGame,
  write: {
    readonly after?: Partial<MultiplayerGame>;
    readonly server?: boolean;
    readonly turnTime?: string;
  } = {}
): Promise<readonly string[]> {
  const statements: string[] = [];
  const env = mutationEnvFor('account without a subscription', CASE_NOW_MS);
  await new MultiplayerGameRepository(counted(db(), statements)).save(
    before,
    {
      ...endMultiplayerGame(before, 'white', 'resignation'),
      ...write.after,
    },
    CASE_NOW_MS,
    {
      server: write.server ?? true,
      turnTime: write.turnTime,
      publish: { createId: env.createId },
    }
  );
  return statements.filter(
    (text) =>
      text.includes('chess_multiplayer_thinking_times') ||
      text.includes('SELECT turn_times')
  );
}

const measured = () =>
  db().query(sql<Record<string, unknown>>`
    SELECT owner_id, side, turns, median_ms, spread_permille, quick_permille
    FROM chess_multiplayer_thinking_times ORDER BY side DESC`);

const WHITE = {
  owner_id: 'alice',
  side: 'white',
  turns: 25,
  median_ms: 6_200,
  spread_permille: 16,
  quick_permille: 0,
};

test('a rated match that ends keeps a few numbers about each person', async () => {
  const statements = await finish(await ongoing());
  const rows = await measured();
  expect(rows).toHaveLength(2);
  expect(rows[0]).toEqual(WHITE);
  expect(rows[1]).toMatchObject({ owner_id: 'bob', side: 'black', turns: 25 });
  expect(statements).toHaveLength(2);
});

test('a room that already sent every time needs no read', async () => {
  const before = await ongoing({ turnTimes: null });
  const statements = await finish(before, {
    after: { turn_times: turnTimes.join('') },
  });
  expect((await measured())[0]).toEqual(WHITE);
  expect(statements).toHaveLength(1);
});

test('the turn that ends the match is measured once', async () => {
  const last = `${PLIES + 1},white,6000,394000;`;
  await finish(await ongoing(), {
    after: { revision: PLIES + 1 },
    turnTime: last,
  });
  expect((await measured())[0]).toMatchObject({ side: 'white', turns: 26 });
});

test('a match with nothing to measure writes nothing', async () => {
  const statements = await finish(await ongoing({ turnTimes: null }));
  expect(await measured()).toEqual([]);
  expect(statements).toHaveLength(1);
});

test('a casual match is neither read nor measured', async () => {
  const statements = await finish(
    await ongoing({ turnTimes: turnTimes.join(''), stakes: 'casual' })
  );
  expect(await measured()).toEqual([]);
  expect(statements).toEqual([]);
});

test('a match still being played is not measured', async () => {
  const before = await ongoing();
  const statements = await finish(before, {
    after: { ...before, revision: PLIES + 1 },
  });
  expect(statements).toEqual([]);
});

test('a device never measures anybody', async () => {
  const statements = await finish(await ongoing(), { server: false });
  expect(await measured()).toEqual([]);
  expect(statements).toEqual([]);
});

test('deleting an account removes what was measured about that person only', async () => {
  const env = mutationEnvFor('account without a subscription', CASE_NOW_MS);
  await finish(await ongoing());
  await eraseFairPlay({ tx: db(), env: { ...env, actorId: 'alice' } });
  const rows = await measured();
  expect(rows).toHaveLength(2);
  expect(rows).toContainEqual({
    owner_id: null,
    side: null,
    turns: null,
    median_ms: null,
    spread_permille: null,
    quick_permille: null,
  });
  expect(rows).toContainEqual(
    expect.objectContaining({ owner_id: 'bob', turns: 25 })
  );
});
