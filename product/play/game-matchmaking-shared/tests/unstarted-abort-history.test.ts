import { expect, test } from 'bun:test';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  abortGame,
  resignGame,
} from '@product/game-matchmaking-shared/game-decisions';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_HISTORY_TABLES,
  MULTIPLAYER_TABLES,
} from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const NOW_MS = Date.parse('2026-12-30T00:00:00.000Z');

const ONGOING: MultiplayerGame = {
  id: 'game-base',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'counting:0',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: 'counting/5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: NOW_MS,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  rematch_of: null,
  white_rating: '1500?',
  black_rating: '1500?',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

async function saveEnded(
  db: SqlClient,
  before: MultiplayerGame,
  after: MultiplayerGame
): Promise<MultiplayerGame> {
  await seedMultiplayerGame(db, before);
  return new MultiplayerGameRepository(db).save(before, after, NOW_MS, {
    server: true,
  });
}

async function seedAbortsAndFinished(db: SqlClient): Promise<void> {
  const abort0: MultiplayerGame = { ...ONGOING, id: 'dodge-0', revision: 0 };
  const abort1: MultiplayerGame = {
    ...ONGOING,
    id: 'dodge-1',
    revision: 1,
    pgn: '1',
    turn: 'bob',
  };
  const abort3p: MultiplayerGame = {
    ...ONGOING,
    id: 'dodge-3p',
    red_id: 'carol',
    revision: 2,
    pgn: '1 2',
    turn: 'carol',
  };
  await saveEnded(db, abort0, abortGame(abort0));
  await saveEnded(db, abort1, abortGame(abort1));
  await saveEnded(db, abort3p, abortGame(abort3p));

  expect(() => resignGame(abort1, 'bob')).toThrow(
    'Abort the multiplayer game instead'
  );
  const started: MultiplayerGame = {
    ...ONGOING,
    id: 'played-resign',
    revision: 2,
    pgn: '1 2',
    turn: 'alice',
  };
  expect(() => abortGame(started)).toThrow('can no longer be aborted');

  await saveEnded(db, started, resignGame(started, 'bob'));
  const drawn: MultiplayerGame = {
    ...ONGOING,
    id: 'played-draw',
    revision: 4,
    pgn: '1 2 3 4',
  };
  await saveEnded(db, drawn, {
    ...drawn,
    outcome: 'draw',
    reason: 'agreement',
    turn: '',
  });
  const timedOut: MultiplayerGame = {
    ...ONGOING,
    id: 'played-timeout',
    revision: 3,
    pgn: '1 2 3',
  };
  await saveEnded(db, timedOut, {
    ...timedOut,
    outcome: 'black',
    reason: 'timeout',
    turn: '',
  });
}

test('Item AE: pre-2-player-move aborts write zero history rows and keep ratings untouched while preserving anti-dodge tracking', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...MATCH_HISTORY_TABLES,
    matchmakingOwners,
  ]);
  try {
    await reconcileOutbox(db);
    await seedAbortsAndFinished(db);

    const historyIds = (
      await db.query(
        sql<{ id: string }>`SELECT id FROM match_history ORDER BY id`
      )
    ).map((r) => r.id);
    expect(historyIds).toEqual([
      'played-draw',
      'played-resign',
      'played-timeout',
    ]);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM match_history_extra_seats`
      )
    ).toEqual([]);
    expect(
      await db.query(
        sql<{
          id: string;
          outcome: string;
          pgn: string;
          turn_times: string | null;
        }>`SELECT id, outcome, pgn, turn_times FROM chess_multiplayer_games WHERE id LIKE 'dodge-%' ORDER BY id`
      )
    ).toEqual([
      { id: 'dodge-0', outcome: 'aborted', pgn: '', turn_times: null },
      { id: 'dodge-1', outcome: 'aborted', pgn: '1', turn_times: null },
      { id: 'dodge-3p', outcome: 'aborted', pgn: '1 2', turn_times: null },
    ]);
    const abortEvents = await db.query(
      sql<{
        id: string;
      }>`SELECT id FROM outbox_events WHERE type LIKE '%chess-game-aborted%' ORDER BY id`
    );
    expect(abortEvents.map((e) => e.id)).toEqual([
      'telemetry:chess.game.aborted:v1:dodge-0',
      'telemetry:chess.game.aborted:v1:dodge-1',
      'telemetry:chess.game.aborted:v1:dodge-3p',
    ]);
    const ratings = await db.query(
      sql<{ owner_id: string; games: number }>`
        SELECT owner_id, games FROM chess_multiplayer_ratings ORDER BY owner_id`
    );
    expect(ratings.map((r) => [r.owner_id, Number(r.games)])).toEqual([
      ['alice', 3],
      ['bob', 3],
    ]);
  } finally {
    await db.disconnect();
  }
});
