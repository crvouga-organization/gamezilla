import type { Driver } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';

const BACK_PRESS_LIMIT = 3;
const BACK_SETTLE_MS = 2_000;

type Goal = ReturnType<Driver['get']>;

async function visibleWithin(goal: Goal, timeoutMs: number): Promise<boolean> {
  try {
    await goal.expect.visible({ timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function hiddenWithin(goal: Goal, timeoutMs: number): Promise<boolean> {
  try {
    await goal.expect.hidden({ timeoutMs });
    return true;
  } catch {
    return false;
  }
}

export async function pressBackOnce(
  ui: Driver,
  timeoutMs: number
): Promise<void> {
  const back = ui.get(Handles.navBack);
  await back.tap({ timeoutMs });
  await hiddenWithin(back, BACK_SETTLE_MS);
}

export async function leaveStoppedSpace(
  ui: Driver,
  timeoutMs: number
): Promise<boolean> {
  const wayBack = ui.get(Handles.spaceStoppedBack);
  if (!(await wayBack.isVisible())) return false;
  await wayBack.tap({ timeoutMs });
  await hiddenWithin(wayBack, BACK_SETTLE_MS);
  return true;
}

export async function pressBackUntilVisible(
  ui: Driver,
  target: string,
  timeoutMs: number
): Promise<void> {
  const goal = ui.get(target);
  const back = ui.get(Handles.navBack);
  for (let press = 0; press < BACK_PRESS_LIMIT; press += 1) {
    if (await goal.isVisible()) return;
    if (!(await back.isVisible())) {
      await goal.expect.visible({ timeoutMs });
      return;
    }
    await back.tap({ timeoutMs });
    if (await visibleWithin(goal, BACK_SETTLE_MS)) return;
  }
  await goal.expect.visible({ timeoutMs });
}

export async function shellShown(ui: Pick<Driver, 'get'>): Promise<boolean> {
  return (
    (await ui.get(Handles.statusCurrentUser).isVisible()) ||
    (await ui.get(Handles.spaceClose).isVisible()) ||
    (await ui.get(Handles.spaceBackToSpaces).isVisible())
  );
}

export async function expectShellShown(
  ui: Pick<Driver, 'get'>,
  timeoutMs?: number
): Promise<void> {
  if (await shellShown(ui)) return;
  await ui.get(Handles.statusCurrentUser).wait('visible', {
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    description: 'the account menu, or the top bar of a space',
    visibleOr: [Handles.spaceClose, Handles.spaceBackToSpaces],
  });
}

const SPACE_WAIT_MS = 15_000;

export async function spaceBarShown(ui: Driver): Promise<boolean> {
  return ui.get(Handles.spaceClose).isVisible();
}

const MINIMIZE_SETTLE_MS = 2_000;

async function dismissResultDialogIfShown(
  ui: Driver,
  timeoutMs: number
): Promise<boolean> {
  const close = ui.get('game-result-close');
  if (!(await close.isVisible())) return false;
  await close.tap({ timeoutMs });
  await close.expect.hidden({ timeoutMs });
  return true;
}

export async function minimizeSpace(
  ui: Driver,
  timeoutMs: number = SPACE_WAIT_MS
): Promise<void> {
  await dismissResultDialogIfShown(ui, timeoutMs);
  const minimize = ui.get(Handles.spaceClose);
  try {
    await minimize.tap({ timeoutMs });
  } catch (error) {
    if (!(await dismissResultDialogIfShown(ui, timeoutMs))) throw error;
    await minimize.tap({ timeoutMs });
  }
  await hiddenWithin(minimize, MINIMIZE_SETTLE_MS);
}

const SPACE_DEPTH_LIMIT = 8;

export async function reachAccountMenu(
  ui: Driver,
  timeoutMs: number
): Promise<ReturnType<Driver['get']>> {
  const account = ui.get(Handles.statusCurrentUser);
  for (let press = 0; press < SPACE_DEPTH_LIMIT; press += 1) {
    if ((await account.isVisible()) || !(await spaceBarShown(ui))) break;
    await minimizeSpace(ui, timeoutMs);
    await expectShellShown(ui, timeoutMs);
  }
  return account;
}

const MENU_OPEN_LIMIT = 3;
const MENU_SETTLE_MS = 2_000;

async function waitForBootRemount(
  ui: Driver,
  timeoutMs: number
): Promise<boolean> {
  const boot = ui.get(Handles.bootLoading);
  if (!(await boot.isVisible())) return false;
  await boot.expect.hidden({ timeoutMs });
  return true;
}

export async function openGlobalMenu(
  ui: Driver,
  item: string,
  timeoutMs: number
): Promise<void> {
  const goal = ui.get(item);
  for (let tap = 0; tap < MENU_OPEN_LIMIT; tap += 1) {
    if (await goal.isVisible()) return;
    const trigger = await reachAccountMenu(ui, timeoutMs);
    if ((await trigger.attribute('aria-expanded')) === 'true') {
      await goal.expect.visible({ timeoutMs });
      return;
    }
    try {
      await trigger.tap({ timeoutMs });
    } catch (error) {
      if (!(await waitForBootRemount(ui, timeoutMs))) throw error;
      continue;
    }
    if (await visibleWithin(goal, MENU_SETTLE_MS)) return;
    if (!(await waitForBootRemount(ui, timeoutMs))) break;
  }
  await goal.expect.visible({ timeoutMs });
}

export async function chooseGlobalMenuItem(
  ui: Driver,
  item: string,
  timeoutMs: number
): Promise<void> {
  const goal = ui.get(item);
  for (let attempt = 0; attempt < MENU_OPEN_LIMIT; attempt += 1) {
    await openGlobalMenu(ui, item, timeoutMs);
    try {
      await goal.tap({ timeoutMs: MENU_SETTLE_MS });
      return;
    } catch (error) {
      if (await goal.isVisible()) throw error;
    }
  }
  await goal.tap({ timeoutMs });
}
