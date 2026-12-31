import { expect, test } from 'bun:test';
import {
  drainOutbox,
  kickRememberedPassOns,
} from '@platform/outbox-shared/drain';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import { rememberedPassOn } from '@platform/outbox-shared/remembered-pass-on';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { rematchIdForGame } from '@product/game-matchmaking-shared/durable-names';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import {
  MultiplayerGameChanged,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';
import {
  GAMES,
  NOW_MS,
  openRoomDb,
  recordingRooms,
  registryFor,
  search,
} from './opponent-search-fixture';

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
      expect(opened.filter((topic) => topic !== 'space:alice')).toEqual([]);
    } finally {
      await db.disconnect();
    }
  });
}
