import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import { handleRoomServiceBody } from '@platform/room-server/handle-room-service';
import { RoomServer } from '@platform/room-server/room-server';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import type { UnsavedStore } from '@platform/room-shared/unsaved';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MultiplayerGameChanged,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import {
  FIRST_MOVE_MS,
  multiplayerDeadlineMs,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { MultiplayerDeadline } from '@product/game-matchmaking-shared/multiplayer-deadline';
import { offerMultiplayerDrawMutation } from '@product/game-matchmaking-shared/multiplayer-draw-mutations';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@product/game-matchmaking-upkeep-shared/settle-due-game';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import {
  createAuthoritativeFixture,
  MINI_C4,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'live';
const RULES = createTurnGames([MINI_C4.registration]);

type Fixture = Awaited<ReturnType<typeof createAuthoritativeFixture>>;

async function withLiveMatch(
  run: (match: {
    readonly fixture: Fixture;
    readonly play: (thinkingMs: number) => Promise<void>;
    readonly runDeadline: () => Promise<MultiplayerGame>;
  }) => Promise<void>
): Promise<void> {
  const fixture = await createAuthoritativeFixture(MINI_C4, GAME_ID);
  const people = [
    await fixture.connect('alice'),
    await fixture.connect('bob'),
  ] as const;
  let revision = 0;
  const flush = async () => {
    for (const { transport } of people) await transport.flush();
  };
  const play = async (thinkingMs: number) => {
    await flush();
    fixture.time.clock.advance(thinkingMs);
    const { client } = present(people[revision % 2], 'the side to move');
    const played = await client
      .command(SubmitMatchMove({ gameId: GAME_ID, revision, uci: '4' }))
      .wait();
    expect(played.kind).toBe('committed');
    revision += 1;
  };
  const runDeadline = async () => {
    const [due] = await fixture.db.query(
      sql<{
        available_at: string;
      }>`SELECT available_at FROM outbox_events WHERE type = ${MultiplayerDeadline.type} ORDER BY available_at DESC, id DESC LIMIT 1`
    );
    const nowMs = Date.parse(present(due, 'a scheduled deadline').available_at);
    fixture.time.clock.set(nowMs);
    await fixture.db.transaction((tx) =>
      settleDueGame(
        tx,
        { gameId: GAME_ID, nowMs, createId: fixture.env.createId },
        RULES,
        fixture.env.rooms
      )
    );
    return present(
      await new MultiplayerGameRepository(fixture.db).byId(GAME_ID),
      'the saved game'
    );
  };
  try {
    await run({ fixture, play, runDeadline });
  } finally {
    await fixture.dispose();
  }
}

async function settlePreparedAndTrack(
  fixture: Fixture,
  nowMs: number,
  prepared: Awaited<ReturnType<typeof prepareSettleDueGame>>
) {
  const statements: string[] = [];
  const notified = await fixture.db.transaction((tx) => {
    const tracked: Parameters<typeof settleDueGame>[0] = {
      query: (q) => {
        statements.push(q.strings.join('?'));
        return tx.query(q);
      },
      run: (q) => {
        statements.push(q.strings.join('?'));
        return tx.run(q);
      },
    };
    return settleDueGame(
      tracked,
      { gameId: GAME_ID, nowMs, createId: fixture.env.createId, prepared },
      RULES,
      fixture.env.rooms
    );
  });
  return { notified, statements };
}

async function readLatestDeadlineMs(fixture: Fixture): Promise<number> {
  const [due] = await fixture.db.query(
    sql<{ available_at: string }>`
      SELECT available_at FROM outbox_events
      WHERE type = ${MultiplayerDeadline.type}
      ORDER BY available_at DESC, id DESC LIMIT 1`
  );
  return Date.parse(present(due, 'a scheduled deadline').available_at);
}

async function readGameChangedIds(fixture: Fixture): Promise<string[]> {
  const rows = await fixture.db.query(
    sql<{ id: string }>`
      SELECT id FROM outbox_events
      WHERE type = ${MultiplayerGameChanged.type} ORDER BY id`
  );
  return rows.map((row) => row.id);
}

async function assertRescheduledWithoutWrite(
  fixture: Fixture,
  nowMs: number,
  prepared: Extract<
    Awaited<ReturnType<typeof prepareSettleDueGame>>,
    { readonly kind: 'reschedule' }
  >
): Promise<void> {
  const expectedDeadline = present(
    multiplayerDeadlineMs(prepared.game),
    'rescheduled deadline'
  );
  expect(expectedDeadline).toBeGreaterThan(nowMs);
  const changedBefore = await readGameChangedIds(fixture);
  const { notified, statements } = await settlePreparedAndTrack(
    fixture,
    nowMs,
    prepared
  );
  expect(notified).toEqual([]);
  expect(
    statements.filter(
      (s) =>
        s.includes('chess_multiplayer_games') ||
        s.includes('matchmaking_owners')
    )
  ).toEqual([]);
  expect(
    await new MultiplayerGameRepository(fixture.db).byId(GAME_ID)
  ).toMatchObject({
    outcome: 'ongoing',
    reason: null,
    revision: 0,
    turn: 'alice',
  });
  expect(await readGameChangedIds(fixture)).toEqual(changedBefore);
  expect(await readLatestDeadlineMs(fixture)).toBe(expectedDeadline);
}

// regression: live-game-cancelled-while-played
test('a game whose moves are only in the match room is rescheduled without a mid-game write or echo at the first-move deadline', async () => {
  await withLiveMatch(async ({ fixture, play }) => {
    for (let move = 0; move < 3; move += 1) await play(4_000);
    const nowMs = await readLatestDeadlineMs(fixture);
    fixture.time.clock.set(nowMs);
    const prepared = await prepareSettleDueGame(
      fixture.db,
      { gameId: GAME_ID, nowMs },
      RULES,
      fixture.env.rooms
    );
    expect(prepared.kind).toBe('reschedule');
    if (prepared.kind !== 'reschedule') return;
    await assertRescheduledWithoutWrite(fixture, nowMs, prepared);
  });
});

// regression: live-game-cancelled-while-played
test('nobody loses on a clock that moves in the match room have already stopped', async () => {
  await withLiveMatch(async ({ fixture, play, runDeadline }) => {
    await play(4_000);
    await play(4_000);
    await fixture.db.transaction((tx) =>
      offerMultiplayerDrawMutation.run(
        { tx: wrapMutationDb(tx, fixture.env).tx, env: fixture.env },
        { spaceId: 'alice-space', gameId: GAME_ID, requestId: 'offer' }
      )
    );
    await play(45_000);
    expect(await runDeadline()).toMatchObject({
      outcome: 'ongoing',
      revision: 2,
      turn: 'alice',
      white_rating_diff: null,
    });
  });
});

test('a side that really runs out of time still loses, with every move kept', async () => {
  await withLiveMatch(async ({ play, runDeadline }) => {
    for (let move = 0; move < 3; move += 1) await play(4_000);
    await runDeadline();
    expect(await runDeadline()).toMatchObject({
      outcome: 'white',
      reason: 'timeout',
      revision: 3,
      black_ms: 0,
    });
  });
});

test('a first move nobody made still cancels the game', async () => {
  await withLiveMatch(async ({ fixture, runDeadline }) => {
    const startedAt = fixture.time.clock.now();
    expect(await runDeadline()).toMatchObject({
      outcome: 'aborted',
      reason: 'first move missed',
      revision: 0,
    });
    expect(fixture.time.clock.now() - startedAt).toBe(FIRST_MOVE_MS);
  });
});

test('a room whose clock runs behind never leaves an overdue game open', async () => {
  await withLiveMatch(async ({ fixture }) => {
    const nowMs = fixture.time.clock.now() + FIRST_MOVE_MS;
    fixture.time.clock.set(nowMs - 1);
    await fixture.db.transaction((tx) =>
      settleDueGame(
        tx,
        { gameId: GAME_ID, nowMs, createId: fixture.env.createId },
        RULES,
        fixture.env.rooms
      )
    );
    const saved = await new MultiplayerGameRepository(fixture.db).byId(GAME_ID);
    expect(saved?.outcome).toBe('aborted');
  });
});

function withMissingUnsaved(
  base: RoomStorage,
  unsaved: UnsavedStore
): RoomStorage {
  const commitCommands = base.commitCommands?.bind(base);
  const forget = base.forget?.bind(base);
  return {
    unsaved,
    loadLiveState: (topic) => base.loadLiveState(topic),
    replaceLiveState: (topic, expectedSeq, payload, revision) =>
      base.replaceLiveState(topic, expectedSeq, payload, revision),
    eraseIdentity: (topic, erasure, invalidation) =>
      base.eraseIdentity(topic, erasure, invalidation),
    loadEventsAfter: (topic, afterSeq, limit) =>
      base.loadEventsAfter(topic, afterSeq, limit),
    getLastSeq: (topic) => base.getLastSeq(topic),
    commitCommand: (topic, commandId, entries) =>
      base.commitCommand(topic, commandId, entries),
    ...(commitCommands === undefined ? {} : { commitCommands }),
    getDedupOutcome: (topic, commandId) =>
      base.getDedupOutcome(topic, commandId),
    putDedupOutcome: (topic, commandId, outcome) =>
      base.putDedupOutcome(topic, commandId, outcome),
    ...(forget === undefined ? {} : { forget }),
  };
}

function createServiceRoomsFor(
  server: RoomServer<RoomState, Message, Message, string>
): RoomServicePort {
  const control = {
    identity: ROOM_SERVICE_IDENTITY,
    disconnect: () => undefined,
  };
  const call = async (body: Record<string, unknown>) => {
    const res = await handleRoomServiceBody(body, server, control);
    if (!res.ok) throw new Error(`Room service refused ${res.status}`);
    return Object(await res.json());
  };
  return {
    read: () => call({ operation: 'read' }),
    send: (_topic, commandId, payload, options) =>
      call({ operation: 'send', commandId, payload, ...options }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => undefined,
  };
}

async function openMissingTailServer(fixture: Fixture, missingAt: number) {
  let isMissing = true;
  const unsaved: UnsavedStore = {
    read: async () => null,
    save: async () => undefined,
    takeBack: async () => 'refused',
    missingSince: async () => (isMissing ? missingAt : null),
    settle: async () => {
      isMissing = false;
    },
  };
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: fixture.topic,
    module: simulationMatchRoom(RULES),
    storage: withMissingUnsaved(fixture.storage, unsaved),
    ...fixture.time,
  });
  await server.ready;
  return { server, rooms: createServiceRoomsFor(server) };
}

test('a room with a missing unsaved tail never reschedules past an expired clock and settles once judged', async () => {
  await withLiveMatch(async ({ fixture }) => {
    const missingAt = fixture.time.clock.now();
    const { server, rooms } = await openMissingTailServer(fixture, missingAt);
    try {
      const dueMs = fixture.time.clock.now() + FIRST_MOVE_MS;
      fixture.time.clock.set(dueMs);
      await expect(
        prepareSettleDueGame(
          fixture.db,
          { gameId: GAME_ID, nowMs: dueMs },
          RULES,
          rooms
        )
      ).rejects.toThrow('Room service refused 503');
      expect(
        (await new MultiplayerGameRepository(fixture.db).byId(GAME_ID))?.outcome
      ).toBe('ongoing');
      const deadlines = await fixture.db.query(
        sql<{ available_at: string }>`
          SELECT available_at FROM outbox_events WHERE type = ${MultiplayerDeadline.type}`
      );
      expect(deadlines.map((row) => Date.parse(row.available_at))).toEqual([
        dueMs,
      ]);

      const judgedMs = missingAt + 10 * 60_000;
      fixture.time.clock.set(judgedMs);
      const prepared = await prepareSettleDueGame(
        fixture.db,
        { gameId: GAME_ID, nowMs: judgedMs },
        RULES,
        rooms
      );
      expect(prepared.kind).toBe('room-synced');
      await fixture.db.transaction((tx) =>
        settleDueGame(
          tx,
          {
            gameId: GAME_ID,
            nowMs: judgedMs,
            createId: fixture.env.createId,
            prepared,
          },
          RULES,
          rooms
        )
      );
      expect(
        await new MultiplayerGameRepository(fixture.db).byId(GAME_ID)
      ).toMatchObject({ outcome: 'aborted', reason: 'first move missed' });
    } finally {
      server.dispose();
    }
  });
});
