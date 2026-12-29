import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { TimeoutError } from '@platform/ui-testing-shared/timeout-error';

const COMMANDS_DRAWN_MS = 3_000;

function unlessLate(error: unknown): void {
  if (!(error instanceof TimeoutError)) throw error;
}

async function offered(trigger: DriverNode): Promise<boolean> {
  if (await trigger.isVisible()) return true;
  await trigger.expect
    .visible({ timeoutMs: COMMANDS_DRAWN_MS })
    .catch(unlessLate);
  return trigger.isVisible();
}

async function openedBy(trigger: DriverNode): Promise<boolean> {
  if ((await trigger.attribute('aria-expanded')) === 'true') return false;
  await trigger.tap();
  return true;
}

export async function withBoardMoves<T>(
  ui: Driver,
  read: () => Promise<T>
): Promise<T> {
  const trigger = ui.get('board-moves');
  const modal = ui.get('game-result-close');
  const present = await offered(trigger);
  let hadModal = present && (await modal.isVisible());
  if (hadModal) await modal.tap();
  let open = present && (await openedBy(trigger));
  const readBelowTheResult = async (error: unknown): Promise<T> => {
    unlessLate(error);
    if (!present || hadModal || !(await modal.isVisible())) throw error;
    await modal.tap();
    hadModal = true;
    open = (await openedBy(trigger)) || open;
    return read();
  };
  try {
    return await read().catch(readBelowTheResult);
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
