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

export function spaceModeTile(modeId: string): string {
  return Handles.spaceMode(modeId);
}

export async function selectedSpaceGame(
  ui: { get(testId: string): DriverNode },
  family: string
): Promise<boolean> {
  return (
    (await ui.get(Handles.spaceGameSelect).attribute('data-target')) === family
  );
}

export async function selectSpaceGame(
  ui: { get(testId: string): DriverNode },
  family: string
): Promise<boolean> {
  const trigger = ui.get(Handles.spaceGameSelect);
  if (!(await trigger.isVisible()) || (await selectedSpaceGame(ui, family)))
    return false;
  if (
    (await trigger.attribute('disabled')) !== null ||
    (await trigger.attribute('aria-disabled')) === 'true'
  )
    return false;
  const option = ui.get(Handles.spaceGameOption(family));
  if (!(await option.isVisible())) await trigger.tap();
  await option.tap();
  return true;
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

export async function chooseSpaceGameAndMode(
  s: ProductHarness,
  ui: { get(testId: string): DriverNode },
  gameId: string
): Promise<boolean> {
  const family = gameFamilyOf(s, gameId);
  if (await selectSpaceGame(ui, family)) return true;
  if (
    (await ui.get(Handles.spaceGameSelect).isVisible()) &&
    !(await selectedSpaceGame(ui, family))
  )
    return true;
  return chooseGameMode(ui, gameId);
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

export async function setUpSpaceGame(
  s: ProductHarness,
  ui: { get(testId: string): DriverNode },
  gameId: string
): Promise<void> {
  const family = gameFamilyOf(s, gameId);
  await pollUntil(
    s,
    async () => {
      const select = ui.get(Handles.spaceGameSelect);
      if (
        (await select.isVisible()) &&
        !(await selectedSpaceGame(ui, family))
      ) {
        await selectSpaceGame(ui, family);
        return null;
      }
      if (family !== gameId) {
        if (!(await selectedSetupMode(ui, gameId))) {
          await chooseGameMode(ui, gameId);
          return null;
        }
      }
      return true;
    },
    { maxMs: 15_000, stepMs: 1, description: `the game parameter ${gameId}` }
  );
}
