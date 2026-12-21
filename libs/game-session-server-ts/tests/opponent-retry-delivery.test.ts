import { expect, test } from 'bun:test';
import { scheduleFormationRetry } from '@libs/game-matchmaking-shared-ts/formation-retry';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { OpponentRequested } from '@libs/game-matchmaking-shared-ts/opponent-requested';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import {
  matchmakingOwners,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';

const STUB_RULES: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: STUB_RULES, capabilities: {} }]);

const ROOMS: RoomServicePort = {
  send: () => Promise.resolve({ ok: true, state: {} }),
  read: () => Promise.resolve({}),
  disconnect: () => Promise.resolve(undefined),
  sendAndDisconnect: () => Promise.resolve({ ok: true, state: {} }),
  hasAuthority: () => Promise.resolve(false),
  setAvailability: () => Promise.resolve(undefined),
  eraseIdentity: () => Promise.resolve(undefined),
};

const NOW_MS = Date.parse('2026-11-30T09:04:00.000Z');
const CRON_PERIOD_MS = 60_000;

async function waitingSearch() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
    matchmakingWaiting,
  ]);
  await reconcileOutbox(db);
  await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES ('alice', 'search-1', ${true})`);
  await db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id)
    VALUES ('search-1', 'alice')`);
  await db.run(sql`INSERT INTO chess_opponent_searches (id, owner_id, search_id)
    VALUES ('alice', 'alice', 'search-1')`);
  return db;
}

function pendingRetries(db: Awaited<ReturnType<typeof waitingSearch>>) {
  return db.query(
    sql<{ type: string }>`SELECT type FROM outbox_events ORDER BY available_at`
  );
}

// regression: outbox-formation-retry-counted-as-held-back-change
test('a matchmaking retry tick is scheduled work, not a change held back', async () => {
  const db = await waitingSearch();
  try {
    const registry = new OutboxConsumerRegistry();
    createGameSessionServer(ROOMS, GAMES).registerOutbox?.(registry);
    await db.transaction((tx) => scheduleFormationRetry(tx, NOW_MS));
    const [retry] = await pendingRetries(db);

    expect(
      registry
        .consumersForType(retry?.type ?? '')
        .map((consumer) => consumer.delivery)
    ).toEqual(['background']);
    expect(
      registry
        .consumersForType(OpponentRequested.type)
        .map((consumer) => consumer.delivery)
    ).toEqual([undefined]);

    let nextId = 0;
    const drained = await drainOutbox({
      db,
      clock: { now: () => NOW_MS + CRON_PERIOD_MS },
      createId: () => `generated-${++nextId}`,
      registry,
      reconcileSinceMs: NOW_MS,
    });

    expect(drained.processed).toBe(1);
    expect((await pendingRetries(db)).map((row) => row.type)).toEqual([
      retry?.type ?? '',
      retry?.type ?? '',
    ]);
  } finally {
    await db.disconnect();
  }
});
