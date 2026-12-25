import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { changeGameSession } from '@product/chess-root-harness/chess-game-session-board';
import { Given, When } from '@product/test-world-harness/define';
import { customSpace } from './game-session-world';

export function customSide(name: string): GameSide {
  if (name === 'White') return 'white';
  if (name === 'Black') return 'black';
  throw new Error(`unknown side ${name}`);
}

Given("{actor} is in {actor}'s space", async (w, actor: string, host: string) =>
  customSpace(w, host, [actor])
);

When(
  '{actor} swaps White and Black in the game session',
  async (w, actor: string) =>
    w.s.apply(changeGameSession, actor, { operation: 'swap' })
);
