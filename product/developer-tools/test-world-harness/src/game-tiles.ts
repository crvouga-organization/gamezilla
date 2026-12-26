import type { DriverNode } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { pollUntil } from './actor-ui';
import type { ProductHarness } from './harness';

export function gameFamilyOf(s: ProductHarness, gameId: string): string {
  const registered = s.harness.composition.app.turnGames.games.find(
    (game) => game.rules.id === gameId
  );
  return registered?.rules.family ?? gameId;
}

export function gameTile(s: ProductHarness, gameId: string): string {
  return Handles.gameMenu(gameFamilyOf(s, gameId));
}

export async function chooseGameMode(
  ui: { get(testId: string): DriverNode },
  gameId: string
): Promise<boolean> {
  const trigger = ui.get(Handles.gameModes);
  if (!(await trigger.isVisible()) || (await selectedSetupMode(ui, gameId)))
    return false;
  const option = ui.get(Handles.gameMode(gameId));
  if (!(await option.isVisible())) await trigger.tap();
  await option.tap();
  return true;
}

export async function selectedSetupMode(
  ui: { get(testId: string): DriverNode },
  gameId: string
): Promise<boolean> {
  return (await ui.get(Handles.gameModes).attribute('data-value')) === gameId;
}

export async function setUpGameMode(
  s: ProductHarness,
  ui: { get(testId: string): DriverNode },
  gameId: string
): Promise<void> {
  await pollUntil(
    s,
    async () => {
      if (await selectedSetupMode(ui, gameId)) return true;
      await chooseGameMode(ui, gameId);
      return null;
    },
    { maxMs: 15_000, stepMs: 1, description: `the setup of ${gameId}` }
  );
}
