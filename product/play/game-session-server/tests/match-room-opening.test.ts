import { expect, test } from 'bun:test';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import {
  drainOutbox,
  kickRememberedPassOns,
} from '@platform/outbox-shared/drain';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import { rememberedPassOn } from '@platform/outbox-shared/remembered-pass-on';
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
import { rematchIdForGame } from '@product/game-matchmaking-shared/durable-names';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import {
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { OpponentRequested } from '@product/game-matchmaking-shared/opponent-requested';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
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
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

async function openRoomDb() {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
  await db.run(sql`CREATE TABLE auth_external_accounts (
    user_id TEXT, provider TEXT, external_id TEXT, deleted_at TEXT
  )`);
  await reconcileOutbox(db);
  return db;
}

function registryFor(rooms: RoomServicePort): OutboxConsumerRegistry {
  const registry = new OutboxConsumerRegistry();
  createGameSessionServer(rooms, GAMES).registerOutbox?.(registry);
  return registry;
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

// regression: match-room-first-opened-by-the-delivery-the-players-wait-on
test("a waiting player's match room is opened before the opponent arrives", async () => {
  const db = await openRoomDb();
  try {
    const opened: string[] = [];
    const registry = registryFor(recordingRooms(opened));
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

function timedRoomSteps(db: SqlClient, createId: () => string) {
  const steps: string[] = [];
  const registry = registryFor({
    ...recordingRooms([]),
    read: async (topic) => {
      steps.push(`opened ${topic}`);
      return {};
    },
  });
  const deliver = () =>
    drainOutbox({
      db,
      clock: { now: () => NOW_MS },
      createId,
      registry,
      measureDelivery: () => {
        steps.push('timing');
        return () => steps.push('timed');
      },
    });
  return { steps, deliver };
}

async function offerRematch(db: SqlClient, gameId: string) {
  await db.run(sql`UPDATE chess_multiplayer_games
    SET outcome = 'white', rematch_offer_by = 'alice' WHERE id = ${gameId}`);
  await db.transaction((tx) =>
    insertOutboxEvent(tx, {
      id: `rematch-offered-${gameId}`,
      message: MultiplayerGameChanged({
        id: gameId,
        white_id: 'alice',
        black_id: 'bob',
        fen: 'stub:0',
        pgn: '',
        revision: 1,
        turn: 'alice',
        outcome: 'white',
        reason: null,
        paused_at_ms: null,
        rematch_offer_by: 'alice',
      }),
      nowIso: new Date(NOW_MS).toISOString(),
      availableAt: new Date(NOW_MS),
    })
  );
}

// regression: rematch-room-first-opened-by-the-delivery-the-players-wait-on
test("an offered rematch's room is opened outside the timed delivery", async () => {
  const db = await openRoomDb();
  try {
    let nextId = 0;
    const createId = () => `generated-${++nextId}`;
    const { steps, deliver } = timedRoomSteps(db, createId);
    await db.transaction((tx) =>
      createMultiplayerGame(
        tx,
        {
          id: 'first-game',
          whiteId: 'alice',
          blackId: 'bob',
          timeControl: '5+0',
          rematchOf: null,
          nowMs: NOW_MS,
          createId,
        },
        GAMES
      )
    );
    await deliver();
    expect(steps).toEqual(['timing', 'timed']);

    steps.length = 0;
    await offerRematch(db, 'first-game');
    await deliver();
    expect(steps).toEqual([
      'timing',
      'timed',
      `opened ${matchRoomTopic(rematchIdForGame('first-game'))}`,
    ]);
  } finally {
    await db.disconnect();
  }
});

async function publishOpening(
  db: SqlClient,
  id: string,
  ready: string,
  offer: string | null
) {
  await db.transaction((tx) =>
    insertOutboxEvent(tx, {
      id,
      nowIso: new Date(NOW_MS).toISOString(),
      message: MultiplayerGameChanged({
        id: 'match',
        white_id: 'alice',
        black_id: 'bob',
        fen: 'stub:0',
        pgn: '',
        revision: 0,
        turn: 'alice',
        outcome: 'ongoing',
        reason: null,
        paused_at_ms: null,
        setup_ready: ready,
        draw_offer_by: offer,
      }),
    })
  );
}

test('room delivery distinguishes equal-revision updates and replays each publication once after a lost acknowledgement', async () => {
  const db = await openRoomDb();
  try {
    const commands = new Map<string, string[]>();
    const registry = registryFor({
      ...recordingRooms([]),
      send: async (_topic, commandId, message) => {
        if (!MultiplayerGameChanged.is(message))
          throw new Error('Not a match projection');
        const game = message.payload;
        const state = JSON.stringify([game.setup_ready, game.draw_offer_by]);
        const seen = commands.get(state) ?? [];
        commands.set(state, [...seen, commandId]);
        return { ok: true, state: {} };
      },
    });
    let next = 0;
    const deps = {
      db,
      registry,
      createId: () => `generated-${++next}`,
      clock: { now: () => NOW_MS },
    };
    await withRememberedOutboxEvents(async () => {
      for (const [id, ready, offer] of [
        ['initial', '', null],
        ['first', 'black', null],
        ['both', 'white,black', null],
        ['offered', 'white,black', 'alice'],
        ['declined', 'white,black', null],
        ['repeated', 'white,black', 'alice'],
      ] as const) {
        await publishOpening(db, id, ready, offer);
        kickRememberedPassOns({ ...deps, eventIds: [id] });
        expect((await rememberedPassOn(id, 'chess.match-room-state'))?.ok).toBe(
          true
        );
      }
    });
    const published = [...commands.values()].flat();
    expect(published).toHaveLength(6);
    expect(new Set(published).size).toBe(6);
    const before = new Map(commands);
    commands.clear();
    await drainOutbox(deps);
    expect(commands.size).toBe(before.size);
    for (const [state, ids] of before) {
      expect(commands.get(state)?.sort()).toEqual([...ids].sort());
    }
  } finally {
    await db.disconnect();
  }
});

for (const change of [
  'expired',
  'joined',
  'left',
  'stopped',
  'ended',
] as const) {
  test(`waiting search follows space lifecycle on ${change}`, async () => {
    const db = await openRoomDb();
    try {
      const opened: string[] = [];
      await search(
        db,
        'alice',
        change === 'expired' ? NOW_MS - 30_000 : NOW_MS
      );
      if (change !== 'expired') {
        await insertOutboxEvent(db, {
          id: change,
          message: spaceRoomMembershipChanged({
            id: change,
            spaceId: 'alice',
            memberId: 'alice',
            change,
          }),
          nowIso: new Date(NOW_MS).toISOString(),
        });
      }
      let nextId = 0;
      const result = await drainOutbox({
        db,
        clock: { now: () => NOW_MS },
        createId: () => `generated-${++nextId}`,
        registry: registryFor(recordingRooms(opened)),
        eventIds: [change === 'expired' ? 'requested-alice' : change],
      });
      expect(result.processed).toBeGreaterThan(0);
      expect(result.notifyUserIds).toEqual(
        change === 'joined' ? [] : ['alice']
      );
      expect(
        await db.query(
          sql<{
            standing: string;
          }>`SELECT standing FROM chess_opponent_searches WHERE owner_id = 'alice'`
        )
      ).toEqual([{ standing: change === 'joined' ? 'waiting' : 'ended' }]);
      expect(
        await db.query(
          sql<{
            id: string;
          }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
        )
      ).toEqual(change === 'joined' ? [{ id: 'search-alice' }] : []);
      expect(opened).toEqual([]);
    } finally {
      await db.disconnect();
    }
  });
}
