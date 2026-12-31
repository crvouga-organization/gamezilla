import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { runLiveMatchCommand } from '@product/game-matchmaking-shared/live-match-command';
import {
  MATCH_AWAY_CLAIM_MS,
  matchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import {
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { GAME_SESSION_AWAY_CLAIM_MS } from '@product/game-session-shared/game-session-refusal';
import {
  createAuthoritativeFixture,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'chess-away-1';
const WAITING_MOVES_ARE_SAVED_MS = 60_000;

test('waiting for an absent opponent takes as long in a matched game as in a game session', () => {
  expect(MATCH_AWAY_CLAIM_MS).toBe(GAME_SESSION_AWAY_CLAIM_MS);
});

// regression: matched-game-held-by-absent-opponent
test('the player who stayed connected claims the win a minute after the other one left', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    const alice = await f.connect('alice');
    const bob = await f.connect('bob');
    for (const [revision, step] of [
      { player: alice, uci: 'f2f3' },
      { player: bob, uci: 'e7e5' },
    ].entries()) {
      const sent = await step.player.client
        .command(SubmitMatchMove({ gameId: GAME_ID, revision, uci: step.uci }))
        .wait();
      expect(sent.kind).toBe('committed');
      await alice.transport.flush();
      await bob.transport.flush();
    }
    const claim = (requestId: string) =>
      runLiveMatchCommand(
        {
          rooms: present(f.env.rooms, 'the room service'),
          games: new MultiplayerGameRepository(f.db),
        },
        f.seeded,
        { kind: 'claim-win', actorId: 'alice' },
        requestId
      );

    f.time.clock.advance(3 * MATCH_AWAY_CLAIM_MS);
    await expect(claim('while-bob-thinks')).rejects.toThrow(
      'Your opponent may still return.'
    );

    bob.client.close();
    bob.transport.destroy();
    await expect(claim('as-soon-as-bob-leaves')).rejects.toThrow(
      'Your opponent may still return.'
    );
    expect(matchPresence(f.server().getCommittedState())).toMatchObject({
      alice: { here: true },
      bob: { here: false, since: f.time.clock.now() },
    });
    f.time.clock.advance(MATCH_AWAY_CLAIM_MS - 1);
    await expect(claim('too-early')).rejects.toThrow(
      'Your opponent may still return.'
    );
    f.time.clock.advance(1);
    expect(await claim('after-a-minute')).toMatchObject({
      outcome: 'white',
      reason: 'opponent stayed away',
    });
    expect(matchRoomGame(f.server().getCommittedState())).toMatchObject({
      outcome: 'white',
    });
  } finally {
    await f.dispose();
  }
});

// regression: opponent-gone-since-a-server-restart-never-counted-as-away
test('an opponent who does not come back after the server restarted can be claimed against', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    const alice = await f.connect('alice');
    const bob = await f.connect('bob');
    for (const [revision, step] of [
      { player: alice, uci: 'f2f3' },
      { player: bob, uci: 'e7e5' },
    ].entries()) {
      const sent = await step.player.client
        .command(SubmitMatchMove({ gameId: GAME_ID, revision, uci: step.uci }))
        .wait();
      expect(sent.kind).toBe('committed');
      await alice.transport.flush();
      await bob.transport.flush();
    }
    f.time.clock.advance(WAITING_MOVES_ARE_SAVED_MS);
    await f.server().readCommittedState();
    await f.coldRestart();
    await f.connect('alice');
    await f.server().readCommittedState();
    const backAt = f.time.clock.now();
    expect(matchPresence(f.server().getCommittedState())).toMatchObject({
      alice: { here: true },
      bob: { here: false, since: backAt },
    });
    f.time.clock.advance(MATCH_AWAY_CLAIM_MS);
    expect(
      await runLiveMatchCommand(
        {
          rooms: present(f.env.rooms, 'the room service'),
          games: new MultiplayerGameRepository(f.db),
        },
        f.seeded,
        { kind: 'claim-win', actorId: 'alice' },
        'a-minute-after-the-restart'
      )
    ).toMatchObject({ outcome: 'white', reason: 'opponent stayed away' });
  } finally {
    await f.dispose();
  }
});
