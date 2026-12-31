import type { Driver } from '@platform/ui-testing-shared/driver';

export async function withBoardMoves<T>(
  ui: Driver,
  read: () => Promise<T>
): Promise<T> {
  const trigger = ui.get('board-moves');
  const modal = ui.get('game-result-close');
  const hadModal = (await trigger.isVisible()) && (await modal.isVisible());
  if (hadModal) await modal.tap();
  const open =
    (await trigger.isVisible()) &&
    (await trigger.attribute('aria-expanded')) !== 'true';
  if (open) await trigger.tap();
  try {
    return await read();
  } finally {
    if (open) {
      await ui.key('escape');
      if (
        (await trigger.isVisible()) &&
        (await trigger.attribute('aria-expanded')) === 'true'
      )
        await trigger.tap();
    }
    if (hadModal && (await ui.get('game-show-result').isVisible()))
      await ui.get('game-show-result').tap();
  }
}

const LIST_CLOSED_BY_RESULT = 2;

export async function awaitBoardMove(
  ui: Driver,
  ply: number,
  timeoutMs: number
): Promise<void> {
  const move = ui.get(`game-session-review-move-${ply}`);
  for (let turn = 0; turn < LIST_CLOSED_BY_RESULT; turn += 1) {
    const listed = await withBoardMoves(ui, async () => {
      await move.wait('visible', {
        timeoutMs,
        visibleOr: ['game-result-close'],
      });
      return move.isVisible();
    });
    if (listed) return;
  }
  await withBoardMoves(ui, () => move.expect.visible({ timeoutMs }));
}
