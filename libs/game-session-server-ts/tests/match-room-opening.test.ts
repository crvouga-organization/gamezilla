import { expect, test } from 'bun:test';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import {
  OPPONENT_POOL_KEY,
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_FORMULAS,
  OPPONENT_TIME_CONTROL_KEY,
  opponentPool,
  opponentPoolSignature,
} from '@libs/game-matchmaking-search-shared-ts/search-config';
import { matchRoomTopic } from '@libs/game-matchmaking-shared-ts/match-room';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { OpponentRequested } from '@libs/game-matchmaking-shared-ts/opponent-requested';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { insertOutboxEvent } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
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

const GAMES = createTurnGames([
  {
    rules: STUB_RULES,
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: '',
        notice: {
          side: (side) => side,
          ending: () => undefined,
          timeoutDraw: () => 'drawn on time',
        },
      },
      history: { record: () => '' },
    },
    unprefixedNamespace: true,
  },
]);

const NOW_MS = Date.parse('2026-12-17T12:00:00.000Z');

function recordingRooms(opened: string[]): RoomServicePort {
  return {
    send: async () => ({ ok: true, state: {} }),
    read: async (topic) => {
      opened.push(topic);
      return {};
    },
    disconnect: async () => undefined,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

async function search(db: SqlClient, owner: string, joinedAtMs: number) {
  const searchId = `search-${owner}`;
  await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${owner}, ${searchId}, ${true})`);
  await db.run(sql`INSERT INTO matchmaking_waiting
      (id, owner_id, accepted_order, partition_signature, group_size, joined_at, data, formulas)
    VALUES (${searchId}, ${owner}, ${joinedAtMs}, ${opponentPoolSignature('5+0', GAMES)}, ${2},
      ${joinedAtMs}, ${JSON.stringify({
        [OPPONENT_POOL_KEY]: opponentPool('5+0', GAMES),
        [OPPONENT_RATING_KEY]: 1500,
        [OPPONENT_TIME_CONTROL_KEY]: '5+0',
      })}, ${JSON.stringify(OPPONENT_SEARCH_FORMULAS)})`);
  await db.run(sql`INSERT INTO chess_opponent_searches (id, owner_id, search_id)
    VALUES (${owner}, ${owner}, ${searchId})`);
  await db.transaction((tx) =>
    insertOutboxEvent(tx, {
      id: `requested-${owner}`,
      message: OpponentRequested({ ownerId: owner }),
      nowIso: new Date(NOW_MS).toISOString(),
      availableAt: new Date(NOW_MS),
    })
  );
}

// regression: match-room-first-opened-by-the-delivery-the-players-wait-on
test("a waiting player's match room is opened before the opponent arrives", async () => {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...MULTIPLAYER_TABLES,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
  try {
    await reconcileOutbox(db);
    const opened: string[] = [];
    const registry = new OutboxConsumerRegistry();
    createGameSessionServer(recordingRooms(opened), GAMES).registerOutbox?.(
      registry
    );
    let nextId = 0;
    const deliver = () =>
      drainOutbox({
        db,
        clock: { now: () => NOW_MS },
        createId: () => `generated-${++nextId}`,
        registry,
        eventIds: [`requested-alice`, `requested-bob`],
      });

    await search(db, 'alice', NOW_MS - 2_000);
    await deliver();
    const waitingFor = [...opened];
    expect(waitingFor).toHaveLength(1);

    await search(db, 'bob', NOW_MS);
    await deliver();
    const games = await db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_games`
    );
    expect(games.map((game) => matchRoomTopic(game.id))).toEqual(waitingFor);
    expect(opened).toEqual(waitingFor);
  } finally {
    await db.disconnect();
  }
});
