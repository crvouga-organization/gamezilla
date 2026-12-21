import type { GameSessionSide } from '@libs/game-session-shared-ts/game-session-state';
import type { ProductHarness } from '@libs/harness-ts/harness';
import { gameSessionSeatName } from './game-session-reads';

export function readGameSessionName(
  s: ProductHarness,
  actor: string,
  side: GameSessionSide
): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    resolve(gameSessionSeatName(s, actor, side));
  });
}
