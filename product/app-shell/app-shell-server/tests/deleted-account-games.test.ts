import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { AppRecovery } from '@product/app-shell-server/app-recovery';
import { productServerApp } from '@product/app-shell-server/app-sub-servers-core';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { APP as BOOT_APP } from '@product/app-shell-shared/app-subs-boot';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';

const NOW_MS = Date.parse('2026-12-28T12:00:00.000Z');

const unreachable = () => Promise.reject(new Error('the room is not running'));
const ROOMS: RoomServicePort = {
  read: unreachable,
  hasAuthority: unreachable,
  setAvailability: unreachable,
  send: unreachable,
  disconnect: unreachable,
  sendAndDisconnect: unreachable,
  eraseIdentity: unreachable,
};

async function serverDb() {
  const dbScope = appPostgresDbScope();
  const { sqlClient } = createEmulatesPostgresSqlClient({ seed: 3, dbScope });
  const ports = createHarnessAdapters({ seed: 3, startMs: NOW_MS });
  await reconcileDeclaredPostgresSchemas({
    sqlClient,
    dbScope,
    logger: createNoopLogger(),
    clock: ports.clock,
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  return { db: sqlClient, ports };
}

async function startGame(
  db: SqlClient,
  gameId: 'chess' | 'quoridor-four',
  [white, black, red, blue]: readonly (string | null)[]
): Promise<void> {
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, red_id, blue_id, fen, pgn, revision, turn, outcome)
    VALUES (${gameId}, ${white}, ${black}, ${red}, ${blue}, ${TURN_GAMES.byId(gameId).initial()}, ${''}, ${0}, ${'white'}, ${'ongoing'})`);
}

function outcomes(db: SqlClient) {
  return db.query(
    sql<{
      id: string;
      outcome: string;
    }>`SELECT id, outcome FROM chess_multiplayer_games ORDER BY id`
  );
}

function confirmDeletion(
  db: SqlClient,
  createId: () => string,
  actorId: string
): Promise<void> {
  const app = productServerApp(BOOT_APP);
  const now = () => new Date(NOW_MS);
  return db.transaction((tx) =>
    app.authorizeMutation({
      name: 'confirmAccountDeletion',
      args: { confirmed: true },
      tx,
      serverNow: now,
      env: {
        actorId,
        deviceId: `${actorId}-device`,
        accountId: actorId,
        isAnon: false,
        now,
        serverNow: now,
        createId,
        turnGames: app.turnGames,
        rooms: ROOMS,
      },
    })
  );
}

// regression: account-deletion-before-the-games-have-loaded
test('a server that has not loaded its games yet takes a deleted account out of every game', async () => {
  const { db, ports } = await serverDb();
  try {
    await startGame(db, 'chess', ['alice', 'bob', null, null]);
    await startGame(db, 'quoridor-four', ['alice', 'bob', 'carol', 'dave']);
    expect(BOOT_APP.turnGames.games).toHaveLength(0);

    await confirmDeletion(db, ports.createId, 'alice');

    expect(await outcomes(db)).toEqual([
      { id: 'chess', outcome: 'aborted' },
      { id: 'quoridor-four', outcome: 'draw' },
    ]);
  } finally {
    await db.disconnect();
  }
});

// regression: restore-stops-at-a-deleted-account-in-a-game
test('restoring a copy from before an account was deleted takes that account out of its running game', async () => {
  const { db, ports } = await serverDb();
  try {
    const recovery = new AppRecovery(db, {
      ...ports,
      rooms: ROOMS,
      objectStore: new ObjectStoreImplInMemory(),
    });
    await startGame(db, 'chess', ['alice', 'bob', null, null]);
    await recovery.save('before-deletion');
    await db.run(sql`INSERT INTO profile_deletion_receipts (id, owner_id, confirmed_at, erase_by)
      VALUES (${'receipt'}, ${'alice'}, ${'2026-12-28T12:00:00.000Z'}, ${'2027-01-27T12:00:00.000Z'})`);

    await recovery.recover('before-deletion');

    expect(await outcomes(db)).toEqual([{ id: 'chess', outcome: 'aborted' }]);
  } finally {
    await db.disconnect();
  }
});
