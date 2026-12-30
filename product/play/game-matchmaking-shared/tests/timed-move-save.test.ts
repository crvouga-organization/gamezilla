import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import sql from '@platform/sql-shared/sql';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { countingRules } from './counting-rules';
import { sealedTx } from './sealed-tx';

const { actorId: ME, accountId } = mutationEnvFor(
  'account without a subscription',
  CASE_NOW_MS
);

const billing = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const GAMES = createTurnGames([
  {
    rules: countingRules('counting'),
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counting/',
        notice: { side: String, ending: String, timeoutDraw: String },
      },
      history: { record: () => '' },
    },
  },
]);

const held: { db?: Awaited<ReturnType<typeof openConformanceDb>> } = {};
const db = () => present(held.db, 'the database of this test');

beforeEach(async () => {
  held.db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billing,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  await reconcileOutbox(db());
  const iso = new Date(CASE_NOW_MS).toISOString();
  await db().run(sql`INSERT INTO spaces
    (id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at, ended_at)
    VALUES (${'space-1'}, ${ME}, ${ME}, ${accountId}, ${iso}, ${iso}, ${null}, ${null})`);
});
afterEach(() => held.db?.disconnect());

async function reminders(): Promise<number> {
  const rows = await db().query(sql<{ id: string }>`
    SELECT id FROM outbox_events
    WHERE id LIKE ${'chess.multiplayer-deadline:["pair"%'}`);
  return rows.length;
}

// regression: timed-move-saved-but-never-shown
test('a move with the clocks over a minute apart is saved in one go', async () => {
  await createMultiplayerGame(
    db(),
    {
      id: 'pair',
      whiteId: ME,
      blackId: 'bob',
      timeControl: 'counting/5+0',
      rematchOf: null,
      nowMs: CASE_NOW_MS,
    },
    GAMES
  );
  await db().run(sql`UPDATE chess_multiplayer_games
    SET revision = ${2}, clock_at_ms = ${CASE_NOW_MS},
      white_ms = ${100_000}, black_ms = ${290_000}
    WHERE id = ${'pair'}`);
  const before = await reminders();
  const env = {
    ...mutationEnvFor('account without a subscription', CASE_NOW_MS + 1_000),
    turnGames: GAMES,
  };
  const { tx, sealed } = sealedTx(db(), env);
  await playMultiplayerMoveMutation.run(
    { tx, env },
    {
      spaceId: 'space-1',
      gameId: 'pair',
      requestId: 'move',
      revision: 2,
      uci: 'count',
    }
  );
  expect(sealed()).toBe(true);
  expect(await new MultiplayerGameRepository(db()).byId('pair')).toMatchObject({
    revision: 3,
    turn: 'bob',
  });
  expect(await reminders()).toBe(before + 2);
});
