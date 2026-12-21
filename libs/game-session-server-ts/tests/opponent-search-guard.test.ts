import { describe, expect, test } from 'bun:test';
import { findNewOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-new-opponent-mutation';
import { findOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-opponent-mutation';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { opponentSearchGuard } from '@libs/game-session-server-ts/opponent-search-guard';
import {
  GameSessionsAttr,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationAuthorizeCtx,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';

const ACTOR = 'player-1';
const SPACE_ID = 'space-1';
const NOW = Date.parse('2026-12-19T12:00:00.000Z');

function mutationEnv(): MutationEnv {
  return {
    actorId: ACTOR,
    deviceId: 'device-1',
    accountId: null,
    isAnon: true,
    now: () => new Date(NOW),
    serverNow: () => new Date(NOW),
    createId: () => 'id-1',
  };
}

function roomsWithActiveSession(
  active: boolean
): Pick<RoomServicePort, 'read'> {
  return {
    read: () =>
      new Promise((resolve) => {
        if (!active) {
          resolve({});
          return;
        }
        const session = newGameSession({
          id: 'session-1',
          creator: ACTOR,
          position: 'chess:start',
        });
        resolve(
          GameSessionsAttr({
            current: { ...session, status: 'active' },
            history: [],
          })
        );
      }),
  };
}

async function openDb() {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, ...SPACES_TABLES]);
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, created_at)
    VALUES (${SPACE_ID}, 'device-1', ${ACTOR}, ${new Date(NOW).toISOString()})
  `);
  return db;
}

async function invokeGuard(
  rooms: Parameters<typeof opponentSearchGuard>[0],
  name: string,
  args: Record<string, unknown>
): Promise<void> {
  const db = await openDb();
  try {
    const env = mutationEnv();
    const { tx } = wrapMutationDb(db, env);
    const guard = opponentSearchGuard(rooms);
    const ctx: MutationAuthorizeCtx = {
      name,
      args,
      tx,
      env,
      serverNow: () => new Date(NOW),
    };
    await guard(ctx);
  } finally {
    await db.disconnect();
  }
}

describe('opponentSearchGuard', () => {
  test('blocks findNewChessOpponent when the player is in an active game session', async () => {
    await expect(
      invokeGuard(roomsWithActiveSession(true), findNewOpponentMutation.name, {
        spaceId: SPACE_ID,
        requestId: 'req-1',
        gameId: 'game-1',
      })
    ).rejects.toThrow(MutationError);
  });

  test('blocks findChessOpponent when the player is in an active game session', async () => {
    await expect(
      invokeGuard(roomsWithActiveSession(true), findOpponentMutation.name, {
        spaceId: SPACE_ID,
        requestId: 'req-1',
        timeControl: '5+0',
      })
    ).rejects.toThrow(MutationError);
  });

  test('allows findNewChessOpponent when the player has no active game session', async () => {
    await expect(
      invokeGuard(roomsWithActiveSession(false), findNewOpponentMutation.name, {
        spaceId: SPACE_ID,
        requestId: 'req-1',
        gameId: 'game-1',
      })
    ).resolves.toBeUndefined();
  });

  test('ignores unrelated mutations without querying rooms or throwing', async () => {
    await expect(
      invokeGuard(
        {
          read: () =>
            Promise.reject(new Error('rooms.read should not be called')),
        },
        'unrelatedMutation',
        {}
      )
    ).resolves.toBeUndefined();
  });
});
