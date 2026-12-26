import { expect } from 'bun:test';
import { inMatchedGame } from '@product/game-matchmaking-harness/matched-game-world';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { readStoredGameSessions } from '@product/game-session-harness/game-session-stored';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { leaveSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Given, Then, When } from '@product/test-world-harness/define';
import {
  type HarnessWorld,
  remember,
} from '@product/test-world-harness/spec-world';
import {
  choose,
  chosen,
  current,
  inSpace,
  toldOf,
} from './game-session-set-up-world';
import {
  before,
  gameOf,
  hostOf,
  setupGameSession,
  spaceLinkOf,
  turnGameOf,
} from './game-world';
import { onlyWatches } from './matched-game-watchers.steps';
import { boardTakesNoMove, playsPuzzles } from './puzzle-world';

Given('Alice and Bob have a game session after their first moves', async (w) =>
  setupGameSession(w, {
    moves: turnGameOf(w).fixtures.firstSideVictory.slice(0, 2),
  })
);
Given(
  '{actor} has left the space after claiming the {gameSide}',
  async (w, person: string, side: GameSessionSide) => {
    remember(w, 'spaceLink', await w.s.read(readSpaceLink, hostOf(w)));
    await inSpace(w, person);
    await chosen(w, person, { operation: 'claim', side });
    await w.s.apply(leaveSpace, person);
  }
);
Given(
  '{actor} has claimed the {gameSide}',
  async (w, person: string, side: GameSessionSide) => {
    await inSpace(w, person);
    await chosen(w, person, { operation: 'claim', side });
  }
);

When('{actor} cancels the game session', async (w, actor: string) =>
  choose(w, actor, { operation: 'cancel' })
);

async function cancelledSession(w: HarnessWorld) {
  const previous = before(w).current;
  if (previous?.status !== 'configuring' || previous.mode !== 'vs-human')
    return current(w);
  const space = (await spaceLinkOf(w)).split('/space/')[1] ?? '';
  const games = await w.s.until((s) => readStoredGameSessions(s, space), {
    pred: (state) => state.current?.status === 'cancelled',
  });
  const game = games.current;
  if (!game || game.id !== previous.id)
    throw new Error('Expected the original table to be cancelled');
  return game;
}

Then('the game session is cancelled with no result', async (w) => {
  const game = await cancelledSession(w);
  expect(game.status).toBe('cancelled');
  expect(game.outcome).toBe('cancelled');
});
Then('neither side has an invitation', async (w) => {
  const game = await cancelledSession(w);
  expect(game.white.kind).not.toBe('invitation');
  expect(game.black.kind).not.toBe('invitation');
});
Then('{actor} cannot make a move', async (w, actor: string) => {
  if (playsPuzzles(w, actor)) return boardTakesNoMove(w, actor);
  if (inMatchedGame(w)) return onlyWatches(w, actor);
  await w.s.apply(openGameSessions, actor, gameOf(w).shared.id);
  const seen = await w.s.read(gameSessionView, actor);
  expect(seen.gates['move'] ?? false).toBe(false);
});
Then(
  '{actor} is told only the creator cancels the game session',
  async (w, actor: string) =>
    toldOf(
      w,
      actor,
      'only the creator cancels the Game Session',
      'only the creator'
    )
);
Then(
  '{actor} is told to resign instead of cancelling',
  async (w, actor: string) => toldOf(w, actor, 'resign instead')
);
