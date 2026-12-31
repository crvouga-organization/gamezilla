import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { runLiveMatchCommand } from '@product/game-matchmaking-shared/live-match-command';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  MultiplayerGameChanged,
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { synchronizeLiveMatchMutation } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import {
  createAuthoritativeFixture,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'restarted-1';
type Fixture = Awaited<ReturnType<typeof createAuthoritativeFixture>>;

const inRoom = (f: Fixture) =>
  present(matchRoomGame(f.server().getCommittedState()), 'the match');

async function savedGame(f: Fixture): Promise<MultiplayerGame> {
  const games = new MultiplayerGameRepository(f.db);
  return present(await games.byId(GAME_ID), 'the saved match');
}

function saveWhatTheRoomKnows(f: Fixture, requestId: string) {
  return f.db.transaction((tx) =>
    synchronizeLiveMatchMutation.run(
      { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
      { gameId: GAME_ID, requestId }
    )
  );
}

async function roomRestartedOneMoveBehind(): Promise<Fixture> {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  const play = async (identity: string, revision: number, uci: string) => {
    const player = await f.connect(identity);
    f.time.clock.advance(2_000);
    const move = SubmitMatchMove({ gameId: GAME_ID, revision, uci });
    expect((await player.client.command(move).wait()).kind).toBe('committed');
  };
  await play('alice', 0, 'f2f3');
  const kept = inRoom(f);
  await play('bob', 1, 'e7e5');
  await saveWhatTheRoomKnows(f, 'both-moves');
  expect((await savedGame(f)).revision).toBe(2);
  f.storage.clearTopic(f.topic);
  await f.coldRestart();
  await f.server().injectServiceCommand({
    id: 'what-was-written-down',
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(kept),
    mayBegin: true,
  });
  expect(inRoom(f).revision).toBe(1);
  return f;
}

// regression: restarted-match-room-takes-a-move-back
test('a room that restarted behind the saved match never takes a saved move back', async () => {
  const f = await roomRestartedOneMoveBehind();
  try {
    const before = await savedGame(f);
    await saveWhatTheRoomKnows(f, 'after-the-restart');
    expect(await savedGame(f)).toEqual(before);
  } finally {
    await f.dispose();
  }
});

test.each(['claim-win', 'claim-draw'] as const)(
  '%s restores the missing move and refuses an immediate claim after restart',
  async (kind) => {
    const f = await roomRestartedOneMoveBehind();
    try {
      const saved = await savedGame(f);
      await f.connect('alice');
      expect(inRoom(f).revision).toBeLessThan(saved.revision);
      await expect(
        runLiveMatchCommand(
          {
            rooms: present(f.env.rooms, 'the room service'),
            games: new MultiplayerGameRepository(f.db),
          },
          saved,
          { kind, actorId: 'alice' },
          'just-returned'
        )
      ).rejects.toThrow('Your opponent may still return.');
      expect(inRoom(f)).toMatchObject({
        revision: saved.revision,
        fen: saved.fen,
        pgn: saved.pgn,
        outcome: 'ongoing',
      });
      expect(await savedGame(f)).toEqual(saved);
    } finally {
      await f.dispose();
    }
  }
);

test('a player who resigns in a room that restarted behind the saved match ends the match as it was saved', async () => {
  const f = await roomRestartedOneMoveBehind();
  try {
    const saved = await savedGame(f);
    const ended = await runLiveMatchCommand(
      {
        rooms: present(f.env.rooms, 'the room service'),
        games: new MultiplayerGameRepository(f.db),
      },
      saved,
      { kind: 'resign', actorId: 'bob' },
      'gives-up'
    ).catch((refusal: unknown) => refusal);
    expect(ended).toMatchObject({
      outcome: 'white',
      pgn: saved.pgn,
      fen: saved.fen,
    });
  } finally {
    await f.dispose();
  }
});

test('a match that ended in a room that restarted behind the saved match is saved as over', async () => {
  const f = await roomRestartedOneMoveBehind();
  try {
    await f.server().injectServiceCommand({
      id: 'ended-in-the-room',
      identity: ROOM_SERVICE_IDENTITY,
      payload: DecideMultiplayerGame({
        gameId: GAME_ID,
        actorId: 'bob',
        kind: 'abort',
      }),
    });
    const { outcome, revision } = inRoom(f);
    expect(outcome).toBe('aborted');
    expect(revision).toBeLessThan((await savedGame(f)).revision);
    const saved = await savedGame(f);
    await saveWhatTheRoomKnows(f, 'after-the-end');
    expect(await savedGame(f)).toMatchObject({
      outcome: 'aborted',
      fen: saved.fen,
      pgn: saved.pgn,
      revision: saved.revision,
    });
    expect((await savedGame(f)).turn_times).toBe(saved.turn_times);
  } finally {
    await f.dispose();
  }
});
