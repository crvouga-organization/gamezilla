import { expect, test } from 'bun:test';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import {
  MatchMoveApplied,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { synchronizeLockedLiveMatch } from '@libs/game-matchmaking-shared-ts/synchronize-live-match-mutation';
import { turnTimesSince } from '@libs/game-matchmaking-shared-ts/turn-times';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { matchmakingOwners } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const GAME_ID = 'timed-live-game';

async function savedLiveGame() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = mutationEnvFor('free account', CASE_NOW_MS);
  await seedMultiplayerGame(db, {
    id: GAME_ID,
    white_id: env.actorId,
    black_id: 'bob',
    fen: 'open:0',
    revision: 0,
    turn: env.actorId,
    outcome: 'ongoing',
    time_control: '5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    clock_at_ms: 0,
  });
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})`);
  return { db, env };
}

function roomServiceFor(room: () => RoomState): RoomServicePort {
  return {
    read: async () => room(),
    send: async () => ({ ok: true, state: room() }),
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: room() }),
    hasAuthority: async () => true,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

function moveAfter(game: MatchRoomGame, whiteMs: number, blackMs: number) {
  return MatchMoveApplied({
    id: game.id,
    revision: game.revision + 1,
    fen: `open:${game.revision + 1}`,
    pgnDelta: String(game.revision + 1),
    turn: game.turn === game.white_id ? game.black_id : game.white_id,
    outcome: 'ongoing',
    reason: null,
    white_ms: whiteMs,
    black_ms: blackMs,
  });
}

async function liveFixture() {
  const { db, env } = await savedLiveGame();
  const repository = new MultiplayerGameRepository(db);
  const stored = async () =>
    present(await repository.byId(GAME_ID), 'stored game');
  let room: RoomState = {};
  const live = () => present(matchRoomGame(room), 'live game');
  const publish = async () => {
    const decided = await matchRoomModule.decide(
      room,
      { id: 'saved', ts: 0, payload: MultiplayerGameChanged(await stored()) },
      ROOM_SERVICE_IDENTITY
    );
    if (!decided.ok) throw new Error('the room refused the saved game');
    for (const event of decided.events)
      room = matchRoomModule.reduce(room, event);
  };
  await publish();
  return {
    db,
    live,
    publish,
    play(whiteMs: number, blackMs: number) {
      room = matchRoomModule.reduce(room, moveAfter(live(), whiteMs, blackMs));
    },
    async save(requestId: string) {
      await synchronizeLockedLiveMatch(
        repository,
        await stored(),
        { ...env, rooms: roomServiceFor(() => room) },
        { nowMs: CASE_NOW_MS, requestId }
      );
      const rows = await db.query(sql<{ turn_times: string | null }>`
        SELECT turn_times FROM chess_multiplayer_games WHERE id = ${GAME_ID}`);
      return rows[0]?.turn_times;
    },
  };
}

// regression: live-moves-lose-thinking-times
test('moves played in the live room keep their thinking times in the saved game', async () => {
  const match = await liveFixture();
  try {
    match.play(300_000, 300_000);
    match.play(300_000, 300_000);
    expect(await match.save('opening')).toBeNull();
    match.play(296_000, 300_000);
    match.play(296_000, 293_500);
    expect(await match.save('middle')).toBe(
      '3,white,4000,296000;4,black,6500,293500;'
    );
    match.play(295_000, 293_500);
    expect(await match.save('end')).toBe(
      '3,white,4000,296000;4,black,6500,293500;5,white,1000,295000;'
    );
  } finally {
    await match.db.disconnect();
  }
});

test('the saved game coming back to the room does not store a reading twice', async () => {
  const match = await liveFixture();
  try {
    match.play(300_000, 300_000);
    match.play(300_000, 300_000);
    match.play(296_000, 300_000);
    await match.save('first');
    await match.publish();
    expect(match.live().turn_times).toBe('3,white,4000,296000;');
    match.play(296_000, 299_000);
    expect(await match.save('second')).toBe(
      '3,white,4000,296000;4,black,1000,299000;'
    );
  } finally {
    await match.db.disconnect();
  }
});

test('only readings after the saved move are new', () => {
  const text = '3,white,4000,296000;4,black,6500,293500;';
  expect(turnTimesSince(text, 2)).toBe(text);
  expect(turnTimesSince(text, 3)).toBe('4,black,6500,293500;');
  for (const none of [turnTimesSince(text, 4), turnTimesSince(null, 0)])
    expect(none).toBeUndefined();
});
