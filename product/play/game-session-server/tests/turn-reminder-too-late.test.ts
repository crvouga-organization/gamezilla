import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { MultiplayerTurnReminderDue } from '@product/game-matchmaking-shared/multiplayer-notices';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { createMultiplayerTurnReminderConsumer } from '@product/game-session-server/multiplayer-turn-reminder-consumer';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const START_MS = Date.parse('2026-12-24T05:00:00.000Z');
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

async function openDailyGame(): Promise<SqlClient> {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...NOTIFICATIONS_TABLES,
  ]);
  await reconcileOutbox(db);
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

async function remindedAfter(ms: number) {
  const db = await openDailyGame();
  const registry = new OutboxConsumerRegistry();
  registry.register(
    createMultiplayerTurnReminderConsumer(
      createTurnGames([{ rules: RULES, capabilities: {} }])
    )
  );
  const { handler } = present(
    registry.get('chess.multiplayer-turn-reminder'),
    'the reminder'
  );
  let made = 0;
  const outcome = await db.transaction((tx) =>
    handler(
      {
        tx,
        clock: { now: () => START_MS + ms },
        createId: () => `made-${String(++made)}`,
      },
      MultiplayerTurnReminderDue(GAME).payload
    )
  );
  const notices = await db.query(
    sql<{ user_id: string; body: string }>`
      SELECT user_id, body FROM notifications`
  );
  await db.disconnect();
  return { notified: outcome?.notifyUserIds ?? [], notices };
}

// regression: a-reminder-to-move-came-after-the-time-was-up
test('a reminder to move is not sent once the time is up', async () => {
  expect(await remindedAfter(DAY_MS - MINUTE_MS)).toEqual({
    notified: ['alice'],
    notices: [{ user_id: 'alice', body: '1 minute left to move.' }],
  });
  expect(await remindedAfter(DAY_MS - 1)).toMatchObject({
    notices: [{ body: '1 minute left to move.' }],
  });
  expect(await remindedAfter(DAY_MS)).toEqual({ notified: [], notices: [] });
});
