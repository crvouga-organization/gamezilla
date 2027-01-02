import { expect, test } from 'bun:test';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { MATCH_HISTORY_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaces } from '@product/spaces-shared/tables';
import {
  type FinishedGamesLostSource,
  readFinishedGamesLost,
} from '../src/finished-games-lost';

const NOW = Date.parse('2026-12-30T12:00:00.000Z');
const STAMP = new Date(NOW).toISOString();
const SPACE = 'river';

function finished(id: string): GameSession {
  return {
    ...newGameSession({
      id,
      creator: 'alice',
      position: 'race:end',
      sides: ['white', 'black'],
    }),
    white: { kind: 'person', person: 'alice' },
    black: { kind: 'person', person: 'bob' },
    status: 'completed',
    startedAt: NOW - 60_000,
    endedAt: NOW,
  };
}

function roomsHolding(
  state: ReturnType<typeof GameSessionsAttr>
): RoomServicePort {
  return {
    send: async () => ({
      ok: true,
      state: GameSessionsAttr({ current: null, history: [] }),
    }),
    read: async () => state,
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

async function lostAfter(
  history: readonly GameSession[],
  keep: (db: SqlClient) => Promise<void>
): Promise<readonly string[]> {
  const db = await openConformanceDb([
    spaces,
    finishedSessions,
    ...MATCH_HISTORY_TABLES,
  ]);
  try {
    await db.run(sql`
      INSERT INTO spaces (id, stopped_at, created_at, updated_at, deleted_at)
      VALUES (${SPACE}, ${STAMP}, ${STAMP}, ${STAMP}, ${null})
    `);
    await keep(db);
    const source: FinishedGamesLostSource = {
      harness: {
        serverSql: { sqlClient: db },
        server: {},
        roomNode: {
          services: roomsHolding(
            GameSessionsAttr({ current: null, history: [...history] })
          ),
        },
      },
    };
    return await readFinishedGamesLost(source);
  } finally {
    await db.disconnect();
  }
}

test('a finished game kept only as a compact match_history row is not lost', async () => {
  const lost = await lostAfter([finished('won')], async (db) => {
    await db.run(sql`
      INSERT INTO match_history
        (id, white_id, black_id, rematch_of, meta, ratings, payload,
         created_at, updated_at, deleted_at)
      VALUES (${`${SPACE}:won`}, 'alice', 'bob', ${null}, 1, ${null}, '',
              ${STAMP}, ${STAMP}, ${null})
    `);
  });
  expect(lost).toEqual([]);
});

test('a finished game kept only as a legacy row is not lost', async () => {
  const lost = await lostAfter([finished('won')], async (db) => {
    await db.run(sql`
      INSERT INTO game_finished_sessions
        (id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome,
         winners, started_at, ended_at, record, created_at, updated_at, deleted_at)
      VALUES (${`${SPACE}:won`}, ${SPACE}, 'race', 'alice', 'bob', ${null},
              ${null}, 'white', ${null}, ${STAMP}, ${STAMP}, '', ${STAMP},
              ${STAMP}, ${null})
    `);
  });
  expect(lost).toEqual([]);
});

test('a finished game kept in neither store is lost', async () => {
  expect(await lostAfter([finished('won')], async () => {})).toEqual([
    `${SPACE}:won`,
  ]);
});
