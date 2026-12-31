import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { registerMatchRoomConsumers } from '@product/game-session-server/multiplayer-room-server';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
import { spaces } from '@product/spaces-shared/tables';

const NOW_MS = Date.parse('2026-12-18T17:00:00.000Z');
const NOW_ISO = new Date(NOW_MS).toISOString();

type DisconnectCall = {
  readonly topic: string;
  readonly identity: string | null;
};

type SeededCase = {
  readonly eventId: string;
  readonly spaceId: string;
  readonly hostId: string;
  readonly memberId: string;
  readonly change: 'left' | 'stopped' | 'ended';
  readonly gameId: string;
  readonly outcome: string;
  readonly playerDeletedAt?: string | null;
  readonly gameDeletedAt?: string | null;
};

const MEMBERSHIP_CASES: readonly SeededCase[] = [
  {
    eventId: 'ev-1',
    spaceId: 'space-aborted',
    hostId: 'host-aborted',
    memberId: 'host-aborted',
    change: 'stopped',
    gameId: 'game-aborted',
    outcome: 'aborted',
  },
  {
    eventId: 'ev-2',
    spaceId: 'space-deleted-player',
    hostId: 'host-deleted-player',
    memberId: 'guest-1',
    change: 'left',
    gameId: 'game-deleted-player',
    outcome: 'ongoing',
    playerDeletedAt: NOW_ISO,
  },
  {
    eventId: 'ev-3',
    spaceId: 'space-deleted-game',
    hostId: 'host-deleted-game',
    memberId: 'guest-2',
    change: 'left',
    gameId: 'game-deleted-game',
    outcome: 'ongoing',
    gameDeletedAt: NOW_ISO,
  },
  {
    eventId: 'ev-4',
    spaceId: 'space-ongoing',
    hostId: 'host-ongoing',
    memberId: 'guest-3',
    change: 'left',
    gameId: 'game-ongoing',
    outcome: 'ongoing',
  },
  {
    eventId: 'ev-5',
    spaceId: 'space-finished',
    hostId: 'host-finished',
    memberId: 'host-finished',
    change: 'ended',
    gameId: 'game-finished',
    outcome: 'white',
  },
  {
    eventId: 'ev-6',
    spaceId: 'space-ending',
    hostId: 'host-ending',
    memberId: 'host-ending',
    change: 'ended',
    gameId: 'game-ending-space',
    outcome: 'ongoing',
  },
];

function recordingDisconnectRooms(calls: DisconnectCall[]): RoomServicePort {
  return {
    send: async () => ({ ok: true, state: {} }),
    read: async () => ({}),
    disconnect: async (topic, identity) => {
      calls.push({ topic, identity });
    },
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

async function seedCase(db: SqlClient, entry: SeededCase): Promise<void> {
  await db.run(sql`INSERT INTO spaces (
    id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at
  ) VALUES (
    ${entry.spaceId}, ${entry.hostId}, ${entry.hostId}, ${null},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
  await db.run(sql`INSERT INTO chess_multiplayer_games (
    id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, created_at, updated_at, deleted_at
  ) VALUES (
    ${entry.gameId}, ${`match-${entry.gameId}`}, ${entry.hostId}, ${'opponent'},
    ${'stub:0'}, ${''}, ${1}, ${entry.hostId}, ${entry.outcome}, ${null},
    ${NOW_ISO}, ${NOW_ISO}, ${entry.gameDeletedAt ?? null}
  )`);
  await db.run(sql`INSERT INTO chess_multiplayer_players (
    id, owner_id, game_id, created_at, updated_at, deleted_at
  ) VALUES (
    ${`player-${entry.gameId}`}, ${entry.hostId}, ${entry.gameId},
    ${NOW_ISO}, ${NOW_ISO}, ${entry.playerDeletedAt ?? null}
  )`);
  await insertOutboxEvent(db, {
    id: entry.eventId,
    message: spaceRoomMembershipChanged({
      id: entry.eventId,
      spaceId: entry.spaceId,
      memberId: entry.memberId,
      change: entry.change,
    }),
    nowIso: NOW_ISO,
  });
}

// regression: match-room-membership-disconnects-aborted-game
// regression: leaving-a-space-wakes-every-finished-match
test('leaving a space cuts people off from its matches that still run, and wakes no room of a match that is over', async () => {
  const db = await openConformanceDb([spaces, ...MULTIPLAYER_TABLES]);
  await reconcileOutbox(db);
  const disconnects: DisconnectCall[] = [];
  const registry = new OutboxConsumerRegistry();
  registerMatchRoomConsumers(registry, recordingDisconnectRooms(disconnects));
  let seq = 0;

  try {
    for (const entry of MEMBERSHIP_CASES) await seedCase(db, entry);
    const result = await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId: () => `id-${++seq}`,
      registry,
    });
    expect(result.processed).toBe(MEMBERSHIP_CASES.length * 2);
    expect(
      disconnects.toSorted((a, b) => a.topic.localeCompare(b.topic))
    ).toEqual([
      { topic: matchRoomTopic('game-ending-space'), identity: null },
      { topic: matchRoomTopic('game-ongoing'), identity: 'guest-3' },
    ]);
  } finally {
    await db.disconnect();
  }
});
