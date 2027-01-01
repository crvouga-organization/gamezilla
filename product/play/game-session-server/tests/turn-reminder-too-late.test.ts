import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import {
  MultiplayerNoticesDue,
  MultiplayerTurnReminderDue,
} from '@product/game-matchmaking-shared/multiplayer-notices';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { createMultiplayerNoticesConsumer } from '@product/game-session-server/multiplayer-notices-consumer';
import { createMultiplayerTurnReminderConsumer } from '@product/game-session-server/multiplayer-turn-reminder-consumer';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import { clientRowToInteraction } from '@product/notifications-shared/row-mapper';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const START_MS = Date.parse('2026-12-24T05:00:00.123Z');
const GAME = { gameId: 'daily-game', revision: 2 };

const RULES: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const TABLES = [
  ...AUTH_TABLES,
  ...MULTIPLAYER_TABLES,
  ...PROFILE_TABLES,
  ...NOTIFICATIONS_TABLES,
  ...OUTBOX_TABLES,
];

async function openPostgres(): Promise<SqlClient> {
  const { sqlClient } = await createEmulatesPostgresTestClient();
  await reconcilePostgresSchema(
    sqlClient,
    registerTables(TABLES),
    sqlClient.dbScope
  );
  return sqlClient;
}

async function openDailyGame(
  engine: 'postgres' | 'sqlite' = 'sqlite'
): Promise<SqlClient> {
  const db =
    engine === 'sqlite'
      ? await openConformanceDb(TABLES)
      : await openPostgres();
  const iso = new Date(START_MS).toISOString();
  await db.run(sql`
    INSERT INTO profile (id, username, created_at, updated_at)
    VALUES (${'alice'}, ${'alice'}, ${iso}, ${iso}),
           (${'bob'}, ${'bob'}, ${iso}, ${iso})`);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (
      id, white_id, black_id, fen, pgn, revision, turn, outcome, time_control,
      white_ms, black_ms, clock_at_ms, draw_offer_by, rematch_offer_by,
      created_at, updated_at
    ) VALUES (
      ${GAME.gameId}, ${'alice'}, ${'bob'}, ${'stub:0'}, ${''},
      ${GAME.revision}, ${'alice'}, ${'ongoing'}, ${'1d'}, ${DAY_MS},
      ${DAY_MS}, ${START_MS}, ${''}, ${''}, ${iso}, ${iso}
    )`);
  return db;
}

const DEADLINE = new Date(START_MS + DAY_MS).toISOString();
const games = createTurnGames([{ rules: RULES, capabilities: {} }]);
const reminder = createMultiplayerTurnReminderConsumer(games);
const notice = createMultiplayerNoticesConsumer(games);

function delivery(db: SqlClient, ms: number) {
  let made = 0;
  const clock = { now: () => START_MS + ms };
  const createId = () => `made-${String(++made)}`;
  return {
    remind: () =>
      db.transaction((tx) =>
        reminder.handler(
          { tx, clock, createId },
          MultiplayerTurnReminderDue(GAME).payload
        )
      ),
    reconcile: () =>
      db.transaction((tx) =>
        notice.handler(
          { tx, clock, createId },
          MultiplayerNoticesDue({ gameId: GAME.gameId }).payload
        )
      ),
  };
}

async function inbox(db: SqlClient) {
  return (await db.query(inboxListSql('alice', 'turns'))).map(
    clientRowToInteraction
  );
}

// regression: a-reminder-to-move-came-after-the-time-was-up
test('a reminder carries the exact move deadline even when delivered in the last minute', async () => {
  for (const ms of [DAY_MS - MINUTE_MS, DAY_MS - 1]) {
    const db = await openDailyGame();
    try {
      expect(await delivery(db, ms).remind()).toEqual({
        notifyUserIds: ['alice'],
      });
      const notices = await inbox(db);
      expect(notices).toHaveLength(1);
      expect(notices[0]?.expiresAt).toBe(DEADLINE);
      expect(notices[0]?.payload).toEqual({
        gameId: GAME.gameId,
        revision: GAME.revision,
        reminder: true,
        opponentUserId: 'bob',
        opponentUsername: 'bob',
      });
      expect(notices[0]?.deepLink).toEqual({ path: '/stub-turn/multiplayer' });
      expect(notices[0]?.body ?? '').not.toContain('left to move');
    } finally {
      await db.disconnect();
    }
  }
});

test('a reminder is never sent at or after expiry or for a previous turn', async () => {
  const db = await openDailyGame();
  try {
    expect(await delivery(db, DAY_MS).remind()).toBeUndefined();
    expect(await delivery(db, DAY_MS + MINUTE_MS).remind()).toBeUndefined();
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = ${GAME.revision + 2}`
    );
    expect(await delivery(db, DAY_MS - MINUTE_MS).remind()).toBeUndefined();
    expect(await inbox(db)).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test.each(['sqlite', 'postgres'] as const)(
  'retrying or reconciling a read reminder in %s does not deliver it again or move the deadline',
  async (engine) => {
    const db = await openDailyGame(engine);
    try {
      await delivery(db, 0).reconcile();
      await db.run(sql`UPDATE notifications SET read_at = created_at`);
      const early = delivery(db, DAY_MS - 3 * 60 * MINUTE_MS);
      expect(await early.remind()).toEqual({ notifyUserIds: ['alice'] });
      const first = present((await inbox(db))[0], 'one reminder');
      expect(first.isUnread).toBe(true);
      expect(first.isActive).toBe(true);
      expect(first.avatar).toEqual({
        fallbackLabel: '@bob',
        avatarConfig: null,
      });
      expect(first.expiresAt).toBe(DEADLINE);
      await db.run(sql`UPDATE notifications SET read_at = created_at`);
      const later = delivery(db, DAY_MS - 10 * MINUTE_MS);
      expect(await later.remind()).toBeUndefined();
      expect(await later.reconcile()).toBeUndefined();
      expect(await inbox(db)).toEqual([{ ...first, isUnread: false }]);
      await db.run(
        sql`UPDATE chess_multiplayer_games SET revision = ${GAME.revision + 2}`
      );
      await later.reconcile();
      expect(await later.remind()).toBeUndefined();
      const current = await inbox(db);
      expect(current).toHaveLength(1);
      expect(current[0]?.isUnread).toBe(true);
      expect(current[0]?.expiresAt).toBeUndefined();
      expect(current[0]?.payload['reminder']).toBeUndefined();
      expect(current[0]?.payload['revision']).toBe(GAME.revision + 2);
    } finally {
      await db.disconnect();
    }
  }
);

test('reconciliation restores a legacy deadline from this turn without reopening the reminder', async () => {
  const db = await openDailyGame();
  try {
    await delivery(db, DAY_MS - 60 * MINUTE_MS).remind();
    const original = present((await inbox(db))[0], 'the original reminder');
    await db.run(sql`
      UPDATE notifications
         SET expires_at = NULL, read_at = created_at, archived_at = created_at,
             body = ${'3 hours left to move.'},
             payload = ${JSON.stringify({ ...original.payload, left: '3 hours' })}`);
    await delivery(db, DAY_MS - MINUTE_MS).reconcile();
    expect(await inbox(db)).toEqual([
      { ...original, isUnread: false, isArchived: true },
    ]);
  } finally {
    await db.disconnect();
  }
});
