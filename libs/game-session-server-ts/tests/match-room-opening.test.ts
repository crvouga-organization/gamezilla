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
import { createMultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-creation';
import { rematchIdForGame } from '@libs/game-matchmaking-shared-ts/match-handoff';
import {
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@libs/game-matchmaking-shared-ts/match-room';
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
import {
  drainOutbox,
  kickRememberedPassOns,
} from '@pkgs/outbox-shared-ts/drain';
import { insertOutboxEvent } from '@pkgs/outbox-shared-ts/outbox';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import { withRememberedOutboxEvents } from '@pkgs/outbox-shared-ts/remembered-events';
import { rememberedPassOn } from '@pkgs/outbox-shared-ts/remembered-pass-on';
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
    send: () => Promise.resolve({ ok: true, state: {} }),
    read: (topic) =>
      new Promise((resolve) => {
        opened.push(topic);
        resolve({});
      }),
    disconnect: () => Promise.resolve(undefined),
    sendAndDisconnect: () => Promise.resolve({ ok: true, state: {} }),
    hasAuthority: () => Promise.resolve(false),
    setAvailability: () => Promise.resolve(undefined),
    eraseIdentity: () => Promise.resolve(undefined),
  };
}

async function openRoomDb() {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...MULTIPLAYER_TABLES,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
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
    read: (topic) =>
      new Promise((resolve) => {
        steps.push(`opened ${topic}`);
        resolve({});
      }),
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
      send: (_topic, commandId, message) =>
        new Promise((resolve) => {
          if (!MultiplayerGameChanged.is(message))
            throw new Error('Not a match projection');
          const game = message.payload;
          const state = JSON.stringify([game.setup_ready, game.draw_offer_by]);
          const seen = commands.get(state) ?? [];
          commands.set(state, [...seen, commandId]);
          resolve({ ok: true, state: {} });
        }),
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
