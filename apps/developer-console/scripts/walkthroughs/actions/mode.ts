import { selectSpaceGameInMode } from '@product/app-shell-harness/space-mode-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Player } from '@product/walkthrough-harness/director';

export async function openMode(
  p: Player,
  mode: string,
  game?: string
): Promise<void> {
  await p.hit(H.spaceMode(mode));
  if (game !== undefined) await selectSpaceGameInMode(p.ui, game);
}
