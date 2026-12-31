import { expect, test } from 'bun:test';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { readyOpponentPools } from '@product/game-matchmaking-search-shared/ready-opponent-pools';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { SeatControlChanged } from '@product/game-matchmaking-shared/simulation-execution';
import {
  GAMES,
  NOW_MS,
  openRoomDb,
  recordingRooms,
  registryFor,
  search,
} from './opponent-search-fixture';

type SentRecord = {
  readonly topic: string;
  readonly type: string;
  readonly payload: unknown;
  readonly options: unknown;
};

async function seedStandaloneOpening(db: SqlClient, tokenHash: string) {
  await db.run(sql`INSERT INTO chess_multiplayer_device_control
    (id, owner_id, client_id, token_hash, epoch)
    VALUES ('alice', 'alice', 'alice-tab', ${tokenHash}, 2)`);
  await db.transaction((tx) =>
    createMultiplayerGame(
      tx,
      {
        id: 'standalone-game',
        whiteId: 'alice',
        blackId: 'bob',
        timeControl: '5+0',
        rematchOf: null,
        nowMs: NOW_MS,
        createId: () => 'gen-1',
      },
      GAMES
    )
  );
}

test('readyOpponentPools keeps live standalone searches, expires lapsed standalone leases, and expires stopped space searches', async () => {
  const db = await openRoomDb();
  try {
    await search(db, 'alice', NOW_MS);
    await search(db, 'bob', NOW_MS);
    await db.run(
      sql`UPDATE chess_opponent_searches SET space_id = NULL WHERE owner_id = 'alice'`
    );
    await db.run(
      sql`UPDATE spaces SET stopped_at = ${new Date(NOW_MS).toISOString()} WHERE id = 'bob'`
    );
    const ended: string[] = [];
    const ready = await db.transaction((tx) =>
      readyOpponentPools(tx, [2], NOW_MS, ended)
    );
    expect(ready.size).toBe(0);
    expect(ended).toEqual(['bob']);
    expect(
      await db.query(
        sql<{
          readonly owner_id: string;
          readonly standing: string;
        }>`SELECT owner_id, standing FROM chess_opponent_searches ORDER BY owner_id`
      )
    ).toEqual([
      { owner_id: 'alice', standing: 'waiting' },
      { owner_id: 'bob', standing: 'ended' },
    ]);
    const lapsedEnded: string[] = [];
    await db.transaction((tx) =>
      readyOpponentPools(tx, [2], NOW_MS + 30_000, lapsedEnded)
    );
    expect(lapsedEnded).toEqual(['alice']);
  } finally {
    await db.disconnect();
  }
});

test('tellMatchRoom seeds seat controls on opening and pass-on fans out SeatControlChanged', async () => {
  const db = await openRoomDb();
  try {
    const tokenHash = await hashControlToken('tok-alice');
    await seedStandaloneOpening(db, tokenHash);
    const sent: SentRecord[] = [];
    const registry = registryFor({
      ...recordingRooms([]),
      send: async (topic, _id, message, options) => {
        sent.push({
          topic,
          type: message.type,
          payload: message.payload,
          options,
        });
        return options?.mayBegin === true
          ? { ok: true, isFirst: true, state: {} }
          : { ok: true, state: {} };
      },
    });
    let nextId = 0;
    const createId = () => `gen-open-${++nextId}`;
    await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId,
      registry,
    });
    expect(
      sent.filter((call) => call.type === SeatControlChanged.type)
    ).toEqual([
      {
        topic: matchRoomTopic('standalone-game'),
        type: SeatControlChanged.type,
        payload: {
          ownerId: 'alice',
          clientId: 'alice-tab',
          tokenHash,
          epoch: 2,
        },
        options: { mayBegin: false },
      },
    ]);
    sent.length = 0;
    const nextHash = await hashControlToken('tok-alice-2');
    await db.transaction((tx) =>
      insertOutboxEvent(tx, {
        id: 'seat-change-3',
        message: SeatControlChanged({
          ownerId: 'alice',
          clientId: 'alice-phone',
          tokenHash: nextHash,
          epoch: 3,
        }),
        nowIso: new Date(NOW_MS).toISOString(),
        availableAt: new Date(NOW_MS),
      })
    );
    await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId,
      registry,
      eventIds: ['seat-change-3'],
    });
    expect(sent).toEqual([
      {
        topic: matchRoomTopic('standalone-game'),
        type: SeatControlChanged.type,
        payload: {
          ownerId: 'alice',
          clientId: 'alice-phone',
          tokenHash: nextHash,
          epoch: 3,
        },
        options: { mayBegin: false },
      },
    ]);
  } finally {
    await db.disconnect();
  }
});

test('tellMatchRoom seeds seat controls when an existing match room has empty seatControls', async () => {
  const db = await openRoomDb();
  try {
    const tokenHash = await hashControlToken('tok-alice');
    await seedStandaloneOpening(db, tokenHash);
    const sent: SentRecord[] = [];
    const existingRegistry = registryFor({
      ...recordingRooms([]),
      send: async (topic, _id, message, options) => {
        sent.push({
          topic,
          type: message.type,
          payload: message.payload,
          options,
        });
        return {
          ok: true,
          state: {
            [MATCH_GAME_KEY]: {
              id: 'standalone-game',
              white_id: 'alice',
              black_id: 'bob',
              fen: 'stub:0',
              pgn: '',
              revision: 1,
              turn: 'bob',
              outcome: 'ongoing',
              reason: null,
              paused_at_ms: null,
            },
          },
        };
      },
    });
    await db.transaction((tx) =>
      insertOutboxEvent(tx, {
        id: 'rev-1',
        message: MultiplayerGameChanged({
          id: 'standalone-game',
          white_id: 'alice',
          black_id: 'bob',
          fen: 'stub:0',
          pgn: '',
          revision: 1,
          turn: 'bob',
          outcome: 'ongoing',
          reason: null,
          paused_at_ms: null,
        }),
        nowIso: new Date(NOW_MS).toISOString(),
        availableAt: new Date(NOW_MS),
      })
    );
    await drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId: () => 'gen-4',
      registry: existingRegistry,
      eventIds: ['rev-1'],
    });
    expect(
      sent.filter((call) => call.type === SeatControlChanged.type)
    ).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});
