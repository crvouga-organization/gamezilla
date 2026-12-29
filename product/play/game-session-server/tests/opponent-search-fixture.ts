import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  OPPONENT_POOL_KEY,
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_FORMULAS,
  OPPONENT_TIME_CONTROL_KEY,
  opponentPool,
  opponentPoolSignature,
} from '@product/game-matchmaking-search-shared/search-config';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { OpponentRequested } from '@product/game-matchmaking-shared/opponent-requested';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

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

export const GAMES = createTurnGames([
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

export const NOW_MS = Date.parse('2026-12-17T12:00:00.000Z');

export function recordingRooms(opened: string[]): RoomServicePort {
  return {
    send: async () => ({ ok: true, state: {} }),
    read: async (topic) => {
      opened.push(topic);
      return {};
    },
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

export async function openRoomDb() {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
  await db.run(sql`CREATE TABLE auth_external_accounts (
    user_id TEXT, provider TEXT, external_id TEXT, deleted_at TEXT
  )`);
  await reconcileOutbox(db);
  return db;
}

export function registryFor(rooms: RoomServicePort): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  createGameSessionServer(rooms, GAMES).registerOutbox?.(registry);
  return registry;
}

export async function search(db: SqlClient, owner: string, joinedAtMs: number) {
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
  await db.run(
    sql`INSERT INTO spaces (id,host_member_id) VALUES (${owner},${owner})`
  );
  await db.run(sql`INSERT INTO chess_opponent_searches (id, owner_id, search_id, space_id, standing, lease_until_ms)
    VALUES (${owner}, ${owner}, ${searchId}, ${owner}, 'waiting', ${joinedAtMs + 30000})`);
  await db.transaction((tx) =>
    insertOutboxEvent(tx, {
      id: `requested-${owner}`,
      message: OpponentRequested({ ownerId: owner }),
      nowIso: new Date(NOW_MS).toISOString(),
      availableAt: new Date(NOW_MS),
    })
  );
}
