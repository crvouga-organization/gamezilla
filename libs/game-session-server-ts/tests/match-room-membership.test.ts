import { expect, test } from 'bun:test';
import { matchRoomTopic } from '@libs/game-matchmaking-shared-ts/match-room';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { registerMatchRoomConsumers } from '@libs/game-session-server-ts/multiplayer-room-server';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { spaceRoomMembershipChanged } from '@libs/spaces-shared-ts/space-withdrawal';
import { spaces } from '@libs/spaces-shared-ts/tables';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { insertOutboxEvent } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
];

function recordingDisconnectRooms(calls: DisconnectCall[]): RoomServicePort {
  return {
    send: () => Promise.resolve({ ok: true, state: {} }),
    read: () => Promise.resolve({}),
    disconnect: (topic, identity) =>
      new Promise<void>((resolve) => {
        calls.push({ topic, identity });

        resolve();
      }),
    sendAndDisconnect: () => Promise.resolve({ ok: true, state: {} }),
    hasAuthority: () => Promise.resolve(false),
    setAvailability: () => Promise.resolve(undefined),
    eraseIdentity: () => Promise.resolve(undefined),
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
test('match-room-membership skips aborted and deleted games while disconnecting active match rooms', async () => {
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
    expect(result.processed).toBe(MEMBERSHIP_CASES.length);
    expect(disconnects).toEqual([
      { topic: matchRoomTopic('game-ongoing'), identity: 'guest-3' },
      { topic: matchRoomTopic('game-finished'), identity: null },
    ]);
  } finally {
    await db.disconnect();
  }
});
