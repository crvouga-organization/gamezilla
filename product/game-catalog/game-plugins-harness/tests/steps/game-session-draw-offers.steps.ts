import { expect } from 'bun:test';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { Given, Then } from '@product/test-world-harness/define';
import { chosen, toldOf } from './game-session-set-up-world';
import { gameOf, hostOf, setupGameSession } from './game-world';

Given(
  '{actor} has a game session under way against a bot',
  async (w, actor: string) =>
    setupGameSession(w, { first: actor, second: 'bot' })
);
Given(
  '{actor} has offered Bob a draw in their game session',
  async (w, offerer: string) => chosen(w, offerer, { operation: 'offer' })
);
Given(
  "{actor} has declined {actor}'s draw offer",
  async (w, actor: string, offerer: string) => {
    await chosen(w, offerer, { operation: 'offer' });
    await chosen(w, actor, { operation: 'reject' });
  }
);
Given('{actor} has since made her/his move', async (w, actor: string) =>
  w.s.apply(makeGameSessionMove, actor, gameOf(w).shared.id)
);

Then('{actor} is told a draw needs two people', async (w, actor: string) =>
  toldOf(w, actor, 'draw agreement needs two people')
);
Then(
  '{actor} is told only the other participant may accept the draw',
  async (w, actor: string) => toldOf(w, actor, 'not the other participant')
);
Then(
  '{actor} is told she may offer a draw again after her next move',
  async (w, actor: string) => toldOf(w, actor, 'offer again after moving')
);
Then('the game session is finished as a draw', async (w) => {
  const { current: game } = await w.s.until(
    (s) => gameSessionView(s, hostOf(w)),
    { pred: (seen) => seen.current?.status === 'completed' }
  );
  expect(game?.outcome).toBe('draw');
});
