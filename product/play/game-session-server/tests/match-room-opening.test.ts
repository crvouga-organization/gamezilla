import { expect, test } from 'bun:test';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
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
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { rematchIdForGame } from '@product/game-matchmaking-shared/durable-names';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import {
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { acceptMultiplayerRematchMutation } from '@product/game-matchmaking-shared/multiplayer-rematch';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { multiplayerRoomGrants } from '@product/game-session-server/multiplayer-room-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import {
  GAMES,
  NOW_MS,
  openRoomDb,
  recordingRooms,
  registryFor,
  search,
} from './opponent-search-fixture';

test('waiting searches do not pre-open match rooms before players match', async () => {
  const db = await openRoomDb();
  try {
    const opened: string[] = [];
    const sent: Array<{ readonly topic: string; readonly options: unknown }> =
      [];
    const registry = registryFor({
      ...recordingRooms(opened),
      send: async (topic, _commandId, _message, options) => {
        sent.push({ topic, options });
        return { ok: true, state: {} };
      },
    });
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
    expect(opened).toEqual([]);
    expect(sent).toEqual([]);

    await search(db, 'bob', NOW_MS);
    await deliver();
    const games = await db.query(
      sql<{ id: string }>`SELECT id FROM chess_multiplayer_games`
    );
    expect(games).toHaveLength(1);
    const topic = matchRoomTopic(games[0]?.id ?? '');
    expect(opened).toEqual([]);
    expect(sent).toEqual([
      { topic, options: { isLast: false, mayBegin: true } },
    ]);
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

test('offering a rematch does not pre-open its rematch room', async () => {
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
    expect(steps).toEqual(['timing', 'timed']);
  } finally {
    await db.disconnect();
  }
});

async function openRematchDb() {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...BILLING_TABLES,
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
  await db.run(sql`CREATE TABLE auth_users (
    id TEXT, is_anon BOOLEAN, deleted_at TEXT
  )`);
  await reconcileOutbox(db);
  return db;
}

async function seedRematchPeople(db: SqlClient) {
  const iso = new Date(NOW_MS).toISOString();
  for (const person of ['alice', 'bob', 'outsider']) {
    await db.run(sql`INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at
    ) VALUES (${person}, ${person}, ${person}, ${null}, ${iso}, ${iso}, ${null})`);
    await db.run(
      sql`INSERT INTO auth_users (id, is_anon, deleted_at) VALUES (${person}, ${false}, ${null})`
    );
  }
}

function rematchEnvFor(
  actorId: string,
  rooms: RoomServicePort,
  createId: () => string
) {
  return {
    actorId,
    deviceId: `dev-${actorId}`,
    accountId: actorId,
    isAnon: false,
    now: () => new Date(NOW_MS),
    serverNow: () => new Date(NOW_MS),
    createId,
    turnGames: GAMES,
    rooms,
  };
}

type SentRoomCall = { readonly topic: string; readonly options: unknown };

async function seedFirstGameForRematch(
  db: SqlClient,
  createId: () => string,
  registry: ReturnType<typeof registryFor>
) {
  await seedRematchPeople(db);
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
  await offerRematch(db, 'first-game');
  await drainOutbox({ db, clock: { now: () => NOW_MS }, createId, registry });
}

async function assertRematchRefusals(
  db: SqlClient,
  rooms: RoomServicePort,
  createId: () => string,
  rematchId: string
) {
  await expect(
    db.transaction((tx) =>
      acceptMultiplayerRematchMutation.run(
        { tx, env: rematchEnvFor('outsider', rooms, createId) },
        { spaceId: 'outsider', gameId: 'first-game', requestId: 'outsider' }
      )
    )
  ).rejects.toThrow('No multiplayer game is available to you.');

  const iso = new Date(NOW_MS).toISOString();
  await db.run(sql`INSERT INTO friends_blocks (
    id, blocker_id, blocked_id, created_at, updated_at, deleted_at
  ) VALUES (${'block-1'}, ${'alice'}, ${'bob'}, ${iso}, ${iso}, ${null})`);
  await expect(
    db.transaction((tx) =>
      acceptMultiplayerRematchMutation.run(
        { tx, env: rematchEnvFor('bob', rooms, createId) },
        { spaceId: 'bob', gameId: 'first-game', requestId: 'blocked' }
      )
    )
  ).rejects.toThrow('The multiplayer rematch offer has ended.');
  expect(
    await db.query(
      sql<{
        id: string;
      }>`SELECT id FROM chess_multiplayer_games WHERE id = ${rematchId}`
    )
  ).toEqual([]);
}

async function assertRematchGrants(db: SqlClient, rematchTopic: string) {
  const grantsFor = (memberId: string) =>
    multiplayerRoomGrants({
      db,
      topic: rematchTopic,
      actor: { memberId, deviceId: memberId, accountId: memberId },
      nowMs: NOW_MS,
    });
  expect(await grantsFor('alice')).toContain(PERMISSION.gameMultiplayerWatch);
  expect(await grantsFor('bob')).toContain(PERMISSION.gameMultiplayerWatch);
  expect(await grantsFor('outsider')).toEqual([]);
  const iso = new Date(NOW_MS).toISOString();
  await db.run(sql`INSERT INTO friends_blocks (
    id, blocker_id, blocked_id, created_at, updated_at, deleted_at
  ) VALUES (${'block-2'}, ${'alice'}, ${'bob'}, ${iso}, ${iso}, ${null})`);
  expect(await grantsFor('bob')).toEqual([]);
}

test('accepting a rematch opens the fresh match room and refuses blocked or non-seated actors', async () => {
  const db = await openRematchDb();
  try {
    let nextId = 0;
    const createId = () => `generated-${++nextId}`;
    const opened: string[] = [];
    const sent: SentRoomCall[] = [];
    const rooms: RoomServicePort = {
      ...recordingRooms(opened),
      send: async (topic, _commandId, _message, options) => {
        sent.push({ topic, options });
        return { ok: true, state: {} };
      },
    };
    const registry = registryFor(rooms);
    const rematchId = rematchIdForGame('first-game');
    const rematchTopic = matchRoomTopic(rematchId);
    await seedFirstGameForRematch(db, createId, registry);
    expect(opened).toEqual([]);
    sent.length = 0;

    await assertRematchRefusals(db, rooms, createId, rematchId);
    expect(sent).toEqual([]);

    await db.run(
      sql`DELETE FROM friends_blocks WHERE friends_blocks.id = ${'block-1'}`
    );
    await db.transaction((tx) =>
      acceptMultiplayerRematchMutation.run(
        { tx, env: rematchEnvFor('bob', rooms, createId) },
        { spaceId: 'bob', gameId: 'first-game', requestId: 'accepted' }
      )
    );
    await drainOutbox({ db, clock: { now: () => NOW_MS }, createId, registry });
    expect(opened.filter((topic) => topic === rematchTopic)).toEqual([]);
    expect(sent.filter((call) => call.topic === rematchTopic)).toEqual([
      { topic: rematchTopic, options: { isLast: false, mayBegin: true } },
    ]);
    await assertRematchGrants(db, rematchTopic);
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

async function seedOpeningMatch(db: SqlClient) {
  const iso = new Date(NOW_MS).toISOString();
  await db.run(sql`INSERT INTO chess_multiplayer_games (
    id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, created_at, updated_at, deleted_at
  ) VALUES (
    ${'match'}, ${'match'}, ${'alice'}, ${'bob'},
    ${'stub:0'}, ${''}, ${0}, ${'alice'}, ${'ongoing'}, ${null},
    ${iso}, ${iso}, ${null}
  )`);
}

test('room delivery distinguishes equal-revision updates and replays each publication once after a lost acknowledgement', async () => {
  const db = await openRoomDb();
  try {
    await seedOpeningMatch(db);
    const commands = new Map<string, string[]>();
    const optionsSeen: unknown[] = [];
    const registry = registryFor({
      ...recordingRooms([]),
      send: async (_topic, commandId, message, options) => {
        if (!MultiplayerGameChanged.is(message))
          throw new Error('Not a match projection');
        optionsSeen.push(options);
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
    expect(optionsSeen).toEqual(
      Array.from({ length: 6 }, () => ({ isLast: false, mayBegin: true }))
    );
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
      expect(opened.filter((topic) => topic !== 'space:alice')).toEqual([]);
    } finally {
      await db.disconnect();
    }
  });
}
