import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { JOURNEY_WAIT_MS, tap } from './journey-gestures';

export async function openMultiplayerFind(ui: Driver): Promise<void> {
  await ui.get('multiplayer-find').wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    visibleOr: ['game-result-close', 'multiplayer-game'],
  });
  if (await ui.get('multiplayer-find').isVisible()) return;
  if (await ui.get('game-result-close').isVisible())
    await tap(ui, 'game-result-close');
  await tap(ui, Handles.navBack);
  await ui
    .get('multiplayer-find')
    .expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
}

export async function chooseMultiplayerTimeControl(
  ui: Driver,
  timeControl: string
): Promise<void> {
  const id = `multiplayer-time-control-${timeControl.replace('+', '-')}`;
  await openMultiplayerFind(ui);
  await tap(ui, 'multiplayer-clock-select');
  const option = ui.get(id);
  await option.expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
  await option.key('enter');
  const selectedControl = await ui
    .get('multiplayer-clock-select')
    .attribute('data-value');
  validation.ok(
    selectedControl === timeControl,
    `The requested multiplayer time control ${timeControl} was not selected`
  );
}
