import { actorUi } from '@product/app-harness/actor-ui';
import type { ProductHarness } from '@product/app-harness/harness';
import { Handles } from '@product/test-ids-shared/handles';
import { ChessBoardFlows } from '@platform/chess-board-core-shared/flows';

export async function readRenderedPuzzleReviewBoard(
  s: ProductHarness,
  actorId: string
) {
  const ui = await actorUi(s, actorId);
  await ui.get(Handles.chessPuzzleBoardFrame).layout();
  await ui.get(Handles.chessPuzzleReviewBoard).layout();
  return new ChessBoardFlows(ui, Handles.chessPuzzleReviewBoard).readProbe();
}
