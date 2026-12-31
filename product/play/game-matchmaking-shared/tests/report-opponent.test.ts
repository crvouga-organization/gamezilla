import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { eraseFairPlay } from '@product/game-matchmaking-shared/account-privacy';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  OPPONENT_REPORT_LIMIT,
  OPPONENT_REPORT_TOO_EARLY,
  OPPONENT_REPORT_UNAVAILABLE,
  REPORTS_PER_DAY,
  reportableOpponents,
  reportOpponentMutation,
} from '@product/game-matchmaking-shared/match-result-mutations';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const DAY_MS = 86_400_000;
const { actorId: ME } = mutationEnvFor(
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

const held: { db?: Awaited<ReturnType<typeof openConformanceDb>> } = {};
const db = () => present(held.db, 'the database of this test');

beforeEach(async () => {
  held.db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
    billing,
  ]);
});
afterEach(() => held.db?.disconnect());

function match(id: string, patch: Partial<MultiplayerGame> = {}) {
  return seedMultiplayerGame(db(), {
    id,
    white_id: ME,
    black_id: 'bob',
    outcome: 'black',
    ...patch,
  });
}

const made = { reports: 0 };

function report(
  gameId: string,
  {
    userId = 'bob',
    nowMs = CASE_NOW_MS,
    env = {},
  }: {
    readonly userId?: string;
    readonly nowMs?: number;
    readonly env?: Partial<MutationEnv>;
  } = {}
) {
  return reportOpponentMutation.run(
    {
      tx: db(),
      env: {
        ...mutationEnvFor('account without a subscription', nowMs),
        createId: () => `report-${++made.reports}`,
        ...env,
      },
    },
    { gameId, userId }
  );
}

const queue = () =>
  db().query(sql<Record<string, unknown>>`
    SELECT game_id, reporter_id, subject_id FROM chess_multiplayer_reports
    WHERE reporter_id IS NOT NULL ORDER BY created_at, game_id`);

test('a report adds one row to the queue and touches nothing else', async () => {
  await match('lost');
  const others = () =>
    Promise.all([
      db().query(
        sql<Record<string, unknown>>`SELECT * FROM chess_multiplayer_games`
      ),
      db().query(
        sql<Record<string, unknown>>`SELECT * FROM chess_multiplayer_ratings`
      ),
      db().query(
        sql<Record<string, unknown>>`SELECT * FROM chess_multiplayer_players`
      ),
    ]);
  const before = await others();
  await report('lost');
  expect(await queue()).toEqual([
    { game_id: 'lost', reporter_id: ME, subject_id: 'bob' },
  ]);
  expect(await others()).toEqual(before);
});

test('reporting the same opponent for the same match again changes nothing', async () => {
  await match('lost');
  await report('lost');
  await report('lost');
  await report('lost', { nowMs: CASE_NOW_MS + 2 * DAY_MS });
  expect(await queue()).toHaveLength(1);
});

test('a person sends a limited number of reports a day', async () => {
  for (let index = 0; index <= REPORTS_PER_DAY; index++)
    await match(`match-${index}`);
  for (let index = 0; index < REPORTS_PER_DAY; index++)
    await report(`match-${index}`);
  const oneTooMany = `match-${REPORTS_PER_DAY}`;
  await expect(report(oneTooMany)).rejects.toMatchObject({
    code: OPPONENT_REPORT_LIMIT,
  });
  await report('match-0');
  expect(await queue()).toHaveLength(REPORTS_PER_DAY);
  await report(oneTooMany, { nowMs: CASE_NOW_MS + DAY_MS });
  expect(await queue()).toHaveLength(REPORTS_PER_DAY + 1);
});

test.each(['ongoing', 'aborted'] as const)(
  'a match that is %s has nobody to report',
  async (outcome) => {
    await match('no-result', { outcome });
    await expect(report('no-result')).rejects.toMatchObject({
      code: OPPONENT_REPORT_TOO_EARLY,
    });
    expect(await queue()).toEqual([]);
  }
);

test.each([
  ['oneself', ME],
  ['somebody who was not there', 'carol'],
  ['somebody who deleted their account', 'deleted:lost:black'],
])('nobody can report %s', async (_who, userId) => {
  await match('lost', { black_id: 'deleted:lost:black', red_id: 'bob' });
  await expect(report('lost', { userId })).rejects.toMatchObject({
    code: OPPONENT_REPORT_UNAVAILABLE,
  });
  expect(await queue()).toEqual([]);
});

test('somebody who only watched the match cannot report its players', async () => {
  await match('watched', { white_id: 'alice' });
  await expect(report('watched')).rejects.toMatchObject({
    code: 'CHESS_GAME_UNAVAILABLE',
  });
});

test('the button offers nobody to a person who was not at the table', () => {
  const table = { white_id: 'ann', black_id: 'bob', red_id: 'deleted:x:red' };
  expect(reportableOpponents(table, 'ann')).toEqual(['bob']);
  expect(reportableOpponents(table, 'carol')).toEqual([]);
});

test('each opponent at a bigger table is reported alone', async () => {
  await match('table', { red_id: 'carol', blue_id: 'dave' });
  await report('table', { userId: 'carol' });
  await report('table', { userId: 'dave' });
  expect((await queue()).map((row) => row['subject_id']).sort()).toEqual([
    'carol',
    'dave',
  ]);
});

test('a device keeps no copy of a report', async () => {
  await match('lost');
  const { serverNow: _serverNow, ...device } = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  );
  await reportOpponentMutation.run(
    { tx: db(), env: device },
    { gameId: 'lost', userId: 'bob' }
  );
  expect(await queue()).toEqual([]);
});

test.each([
  ['the person who sent it', ME],
  ['the person it is about', 'bob'],
])('a report goes when %s deletes their account', async (_who, actorId) => {
  await match('lost');
  await report('lost');
  const env = mutationEnvFor('account without a subscription', CASE_NOW_MS);
  await eraseFairPlay({ tx: db(), env: { ...env, actorId } });
  expect(await queue()).toEqual([]);
});
