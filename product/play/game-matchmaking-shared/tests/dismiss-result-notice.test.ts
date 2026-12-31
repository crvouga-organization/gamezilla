import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { dismissMultiplayerResultNoticeMutation } from '@product/game-matchmaking-shared/match-result-mutations';
import { multiplayerResultNoticeSource } from '@product/game-matchmaking-shared/multiplayer-notices';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { buildNotificationId } from '@product/notifications-shared/notification-id';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const ENV = mutationEnvFor('account without a subscription', CASE_NOW_MS);
const NOW = new Date(CASE_NOW_MS).toISOString();

const held: { db?: Awaited<ReturnType<typeof openConformanceDb>> } = {};
const db = () => present(held.db, 'the database of this test');

beforeEach(async () => {
  held.db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...NOTIFICATIONS_TABLES,
  ]);
  await seedMultiplayerGame(db(), {
    id: 'over',
    white_id: ENV.actorId,
    black_id: 'bob',
    outcome: 'black',
  });
  for (const person of [ENV.actorId, 'bob'])
    await db().run(sql`INSERT INTO notifications (id, user_id, created_at, updated_at)
      VALUES (${noticeOf(person)}, ${person}, ${NOW}, ${NOW})`);
});
afterEach(() => held.db?.disconnect());

const noticeOf = (person: string) =>
  buildNotificationId(multiplayerResultNoticeSource('over'), person);

const dismiss = (env: MutationEnv = ENV) =>
  dismissMultiplayerResultNoticeMutation.run(
    { tx: db(), env },
    { gameId: 'over' }
  );

async function dismissed(): Promise<readonly string[]> {
  const rows = await db().query(sql<{ readonly user_id: string }>`
    SELECT user_id FROM notifications WHERE dismissed_at IS NOT NULL`);
  return rows.map(({ user_id }) => user_id);
}

test('dismissing the result of a match leaves the notice of the opponent', async () => {
  await dismiss();
  expect(await dismissed()).toEqual([ENV.actorId]);
});

test('a device waits for the server to dismiss the result', async () => {
  const { serverNow: _serverNow, ...device } = ENV;
  await dismiss(device);
  expect(await dismissed()).toEqual([]);
});

test('nobody dismisses the result of a match they did not play', async () => {
  await expect(dismiss({ ...ENV, actorId: 'carol' })).rejects.toMatchObject({
    code: 'CHESS_GAME_UNAVAILABLE',
  });
  expect(await dismissed()).toEqual([]);
});
