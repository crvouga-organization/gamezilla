import { expect } from 'bun:test';
import {
  gameHistoryStatistics,
  openGameHistory,
  reviewGameSessionMove,
} from '@product/game-session-harness/game-history-actions';
import { switchSpaceGame } from '@product/game-session-harness/game-navigation';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@product/game-session-harness/game-session-lineup';
import { Given, Then, When } from '@product/test-world-harness/define';
import { inSpace } from './game-session-set-up-world';
import {
  anotherTurnGame,
  before,
  gameOf,
  positionAfter,
  setupGameSession,
  turnGameOf,
  view,
} from './game-world';

Given('Alice has won a game session', async (w) =>
  setupGameSession(w, { moves: turnGameOf(w).fixtures.firstSideVictory })
);
Given(
  "{actor} watched {actor}'s victory over {actor}",
  async (w, watcher: string, winner: string, loser: string) => {
    const moves = turnGameOf(w).fixtures.firstSideVictory;
    await setupGameSession(w, {
      host: winner,
      second: loser,
      moves: moves.slice(0, -1),
    });
    await inSpace(w, watcher);
    await view(w, watcher);
    await w.s.apply(
      playRemainingGameSessionMoves,
      winner,
      loser,
      moves.slice(-1)
    );
  }
);
Given(
  '{actor} has won a game session of another game',
  async (w, actor: string) => {
    const other = anotherTurnGame(w, 'history');
    await w.s.apply(establishGameSession, other.shared.id, {
      host: actor,
      first: actor,
      moves: other.fixtures.firstSideVictory,
    });
    await w.s.apply(switchSpaceGame, actor, gameOf(w).shared.id);
  }
);
When('{actor} reviews the third move', async (w, actor: string) => {
  await w.s.apply(reviewGameSessionMove, actor, 3);
});
When('{actor} reviews the starting position', async (w, actor: string) => {
  await w.s.apply(reviewGameSessionMove, actor, 0);
});
When('{actor} reviews a move that was not played', async (w, actor: string) => {
  const played = (await view(w, actor)).current?.moves.length ?? 0;
  await w.s.apply(reviewGameSessionMove, actor, played + 1);
});
When("{actor} opens the game's history", async (w, actor: string) => {
  await w.s.apply(openGameHistory, actor);
});
Then('{actor} sees the board after three moves', async (w, actor: string) => {
  const seen = await view(w, actor);
  const moves = seen.current?.moves.map((move) => move.uci) ?? [];
  expect(seen.displayFen).toBe(positionAfter(w, moves, 3));
});
Then("{actor} sees the game's starting position", async (w, actor: string) => {
  const seen = await view(w, actor);
  expect(seen.reviewPly).toBe(0);
  expect(seen.displayFen).toBe(gameOf(w).shared.registration.rules.initial());
});
Then('the finished game session is unchanged', async (w) => {
  expect((await view(w)).current).toEqual(before(w).current);
});
Then('{actor} is told that move was not played', async (w, actor: string) => {
  expect((await view(w, actor)).error).toBe('no such move');
});
Then(
  '{actor} sees her victory and its participants',
  async (w, actor: string) => {
    const stats = await w.s.read(gameHistoryStatistics, actor);
    expect([stats.wins, stats.losses, stats.draws]).toEqual([1, 0, 0]);
    expect(stats.record).not.toBe('');
  }
);
Then('{actor} sees no victories', async (w, actor: string) => {
  expect((await w.s.read(gameHistoryStatistics, actor)).wins).toBe(0);
});
