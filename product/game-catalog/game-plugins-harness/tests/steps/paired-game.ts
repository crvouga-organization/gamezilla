import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { isMultiplayerGame } from './memo-guards';

export function pairedGame(w: HarnessWorld): MultiplayerGame {
  const game: unknown = w.memo.get('multiplayer:game');
  if (!isMultiplayerGame(game)) throw new Error('No matched game was set up');
  return game;
}
