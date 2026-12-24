import { heldMatchedGame } from '@product/game-matchmaking-harness/matched-game-world';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

export async function rememberOfflineBoard(w: HarnessWorld, actor: string) {
  const key = `multiplayer:offline-board:${actor}`;
  if (w.memo.has(key)) return;
  const game = await w.s.read(heldMatchedGame, actor);
  if (game === null) return;
  w.memo.set(key, game);
}
