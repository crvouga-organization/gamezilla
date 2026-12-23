import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import type { ProductHarness } from '@product/app-harness/harness';
import { gameSessionSeatName } from './game-session-reads';

export async function readGameSessionName(
  s: ProductHarness,
  actor: string,
  side: GameSessionSide
): Promise<string | null> {
  return gameSessionSeatName(s, actor, side);
}
