import type { Driver } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';

const MODE_READS = 50;
const MODE_WAIT_MS = 40_000;

export async function selectSpaceGameInMode(
  ui: Driver,
  family: string,
  timeoutMs: number = MODE_WAIT_MS
): Promise<void> {
  const select = ui.get(Handles.spaceGameSelect);
  await select.expect.visible({ timeoutMs });
  if ((await select.attribute('data-target')) === family) return;
  const option = ui.get(Handles.spaceGameOption(family));
  if (!(await option.isVisible())) await select.tap({ timeoutMs });
  await option.tap({ timeoutMs });
  for (let read = 0; read < MODE_READS; read += 1) {
    if ((await select.attribute('data-target')) === family) return;
    await select.expect.visible({ timeoutMs });
  }
  throw new Error(`${family} is not selected after choosing it`);
}
