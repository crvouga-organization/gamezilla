import { describe, expect, test } from 'bun:test';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import type {
  MutationAuthorizeCtx,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  findNewOpponentMutation,
  findOpponentMutation,
} from '@product/game-matchmaking-shared/find-opponent-mutation';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  takeControlAndStopOpponentSearchMutation,
  withdrawPreparedOpponentSearchMutation,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { opponentSearchGuard } from '@product/game-session-server/opponent-search-guard';
import {
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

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
    read: async () => {
      if (!active) return {};
      const session = newGameSession({
        id: 'session-1',
        creator: ACTOR,
        position: 'chess:start',
      });
      return GameSessionsAttr({
        current: { ...session, status: 'active' },
        history: [],
      });
    },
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

test('opponentSearchGuard allows stopping a standalone search during an active game session', async () => {
  await expect(
    invokeGuard(
      roomsWithActiveSession(true),
      takeControlAndStopOpponentSearchMutation.name,
      {
        requestId: 'stop',
        searchId: 'current',
        spaceControl: { clientId: 'laptop', token: 'proof' },
      }
    )
  ).resolves.toBeUndefined();
});

test('an active game session still allows withdrawing a pending search', async () => {
  await expect(
    invokeGuard(
      roomsWithActiveSession(true),
      withdrawPreparedOpponentSearchMutation.name,
      {
        requestId: 'withdraw',
        pendingFind: 'pending',
        searchId: JSON.stringify([ACTOR, 'pending']),
        spaceControl: { clientId: 'phone', token: 'proof' },
      }
    )
  ).resolves.toBeUndefined();
});

describe('opponentSearchGuard', () => {
  test.each(['prepare', 'activate'])(
    'checks active game sessions before the %s phase of a prepared search',
    async (phase) => {
      const args = { phase, requestId: 'req-1', timeControl: '5+0' };
      const invoke = (active: boolean) =>
        invokeGuard(
          roomsWithActiveSession(active),
          preparedOpponentSearchMutation.name,
          args
        );
      await expect(invoke(true)).rejects.toMatchObject({ code: 'restricted' });
      await expect(invoke(false)).resolves.toBeUndefined();
    }
  );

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
          read: async () => {
            throw new Error('rooms.read should not be called');
          },
        },
        'unrelatedMutation',
        {}
      )
    ).resolves.toBeUndefined();
  });
});
