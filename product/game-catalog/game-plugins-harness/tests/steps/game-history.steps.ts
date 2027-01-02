import { expect } from 'bun:test';
import { openPersonFromSearch } from '@product/friends-harness/person-actions';
import { prepareNamedFriend } from '@product/friends-harness/setup-friend-request';
import { recordWithPerson } from '@product/game-matchmaking-harness/profile-match-activity';
import {
  gameHistoryStatistics,
  openGameHistory,
  reviewGameSessionMove,
} from '@product/game-session-harness/game-history-actions';
import {
  openSpaceMode,
  switchSpaceGame,
} from '@product/game-session-harness/game-navigation';
import {
  gameHistoryReviewPosition,
  reviewLatestGameSession,
} from '@product/game-session-harness/game-session-history';
import {
  establishGameSession,
  playRemainingGameSessionMoves,
} from '@product/game-session-harness/game-session-lineup';
import { startSpace } from '@product/spaces-harness/space-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Given, Then, When } from '@product/test-world-harness/define';
import { gameFamilyOf } from '@product/test-world-harness/game-tiles';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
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
async function openHistoryForCurrentGame(w: HarnessWorld, actor: string) {
  const id = gameOf(w).shared.id;
  const family = await w.s.read(gameFamilyOf, id);
  await w.s.apply(openSpaceMode, actor, 'history', family);
  if (family !== id) {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('history-mode-' + id).tap();
  }
}
When("{actor} opens the game's history", async (w, actor: string) => {
  const ui = await w.s.read(actorUi, actor);
  if (await ui.get(Handles.spaceModes).isVisible()) {
    await openHistoryForCurrentGame(w, actor);
    return;
  }
  await w.s.apply(openGameHistory, actor);
});
async function enterAnotherSpace(w: HarnessWorld, actor: string) {
  await w.s.apply(startSpace, actor);
  await openHistoryForCurrentGame(w, actor);
}
When(
  "{actor} opens the game's history in another space",
  async (w, actor: string) => {
    await enterAnotherSpace(w, actor);
  }
);
When(
  '{actor} reviews her victory in another space',
  async (w, actor: string) => {
    await enterAnotherSpace(w, actor);
    await w.s.apply(reviewLatestGameSession, actor);
  }
);
When(
  "{actor} and {actor} open each other's profile after playing",
  async (w, one: string, other: string) => {
    for (const person of [one, other]) await prepareNamedFriend(w.s, person);
    await w.s.apply(openPersonFromSearch, one, other);
    await w.s.apply(openPersonFromSearch, other, one);
  }
);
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
Then(
  '{actor} sees the board as it was when she won',
  async (w, actor: string) => {
    const won = before(w).current?.fen;
    const shown = await w.s.until((s) => gameHistoryReviewPosition(s, actor), {
      pred: (position) => position !== null,
    });
    expect(won).toBeString();
    expect(shown).toBe(won ?? null);
  }
);
Then('the finished game session is unchanged', async (w) => {
  expect((await view(w)).current).toEqual(before(w).current);
});
Then('{actor} is told that move was not played', async (w, actor: string) => {
  expect((await view(w, actor)).error).toBe('no such move');
});
Then(
  '{actor} sees her victory and its participants',
  async (w, actor: string) => {
    const stats = await w.s.until((s) => gameHistoryStatistics(s, actor), {
      pred: ({ record }) => record !== '',
    });
    expect([stats.wins, stats.losses, stats.draws]).toEqual([1, 0, 0]);
    expect(stats.record).not.toBe('');
  }
);
Then('{actor} sees no victories', async (w, actor: string) => {
  expect((await w.s.read(gameHistoryStatistics, actor)).wins).toBe(0);
});
Then('{actor} sees an empty history', async (w, actor: string) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get('game-history-empty').expect.visible();
});
Then(
  '{actor} sees that she/he won {int} and {actor} won {int} of their games',
  async (
    w,
    ...[actor, own, other, theirs]: [string, number, string, number]
  ) => {
    const shown = await w.s.until((s) => recordWithPerson(s, actor, other), {
      pred: ({ won }) => won !== null,
    });
    expect(shown.won).toMatch(new RegExp(`won\\s*${own}$`));
    expect(shown.lost).toMatch(new RegExp(`won\\s*${theirs}$`));
  }
);

When('{actor} opens the history choices', async (w, actor: string) => {
  const ui = await w.s.read(actorUi, actor);
  await ui.get('history-menu').tap();
});
Then(
  '{actor} can download her game history on this device',
  async (w, actor: string) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('history-download').expect.visible();
  }
);
Then(
  '{actor} can open a game file without a history download',
  async (w, actor: string) => {
    const ui = await w.s.read(actorUi, actor);
    await ui.get('history-open').expect.visible();
    await ui.get('history-download').expect.hidden();
  }
);
