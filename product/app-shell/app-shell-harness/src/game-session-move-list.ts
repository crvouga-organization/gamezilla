import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';

const RESULT_OPENS_WITHIN_MS = 2_000;

async function openList(
  trigger: DriverNode,
  modal: DriverNode
): Promise<{ readonly coveredByModal: boolean }> {
  try {
    await trigger.tap({ timeoutMs: RESULT_OPENS_WITHIN_MS });
    return { coveredByModal: false };
  } catch {
    const coveredByModal = await modal.isVisible();
    if (coveredByModal) await modal.tap();
    await trigger.tap();
    return { coveredByModal };
  }
}

export async function withBoardMoves<T>(
  ui: Driver,
  read: () => Promise<T>
): Promise<T> {
  const trigger = ui.get('board-moves');
  const modal = ui.get('game-result-close');
  let hadModal = (await trigger.isVisible()) && (await modal.isVisible());
  if (hadModal) await modal.tap();
  const open =
    (await trigger.isVisible()) &&
    (await trigger.attribute('aria-expanded')) !== 'true';
  if (open) {
    const { coveredByModal } = await openList(trigger, modal);
    hadModal ||= coveredByModal;
  }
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

const GAME_ENDS_ONCE = 2;

export async function awaitBoardMove(
  ui: Driver,
  ply: number,
  timeoutMs: number
): Promise<void> {
  const move = ui.get(`game-session-review-move-${ply}`);
  for (let opening = 0; opening < GAME_ENDS_ONCE; opening += 1) {
    const listed = await withBoardMoves(ui, async () => {
      await move.wait('visible', {
        timeoutMs,
        visibleOr: ['game-result-close', 'game-show-result'],
      });
      return move.isVisible();
    });
    if (listed) return;
  }
  await withBoardMoves(ui, () => move.expect.visible({ timeoutMs }));
}
