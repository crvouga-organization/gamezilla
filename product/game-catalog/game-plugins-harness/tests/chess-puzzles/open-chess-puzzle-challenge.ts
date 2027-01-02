import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import type { OpenHarness } from '@product/test-world-harness/open-harness';

export async function openChessPuzzleChallenge(
  s: OpenHarness,
  actor: string,
  screen: 'puzzle-sprint' | 'puzzle-survival'
) {
  await s.apply(openSpaceMode, actor, screen, 'chess');
}
