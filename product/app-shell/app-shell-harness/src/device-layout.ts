import { describeControl, keyboardStops } from '@platform/a11y-shared/controls';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorPage,
  keyboardElement,
  keyboardToStart,
  pressTab,
} from '@product/test-world-harness/actor-page';
import {
  actorUi,
  ensureActor,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openSettings } from '@product/test-world-harness/shell-actions';
import { readSoundsOn } from '@product/test-world-harness/sounds-preference';
import { turnSoundsOff } from './app-settings';

function offeredControls(page: HTMLElement) {
  return keyboardStops(page).filter(
    (control) =>
      !control.matches(
        'input[aria-hidden="true"][tabindex="-1"][data-slot="switch-input"]'
      )
  );
}
export const changeAvailableSpace = scenarioAction({
  name: 'changeAvailableSpace',
  act: async (s, actor: string, width: number, height: number) => {
    await ensureActor(s, actor);
    const device = s.actors.get(actor);
    if (device === undefined) throw new Error('Device missing');
    await device.setViewport({ width, height });
    await s.session.waitForIdle();
  },
});
export const saveLayoutPreferences = scenarioAction({
  name: 'saveLayoutPreferences',
  act: async (s, actor: string) => {
    await Promise.resolve(turnSoundsOff.act(s, actor));
    await Promise.resolve(openSettings.act(s, actor));
  },
});
export async function layoutPlaceAndPreferences(
  s: ProductHarness,
  actor: string
) {
  const device = s.actors.get(actor);
  if (device === undefined) throw new Error('Device missing');
  return {
    place: await device.currentPath(),
    sounds: await readSoundsOn(s, actor),
  };
}
export async function layoutControls(s: ProductHarness, actor: string) {
  return offeredControls(await actorPage(s, actor))
    .map(
      (control) =>
        control.getAttribute('data-testid') ?? describeControl(control)
    )
    .sort();
}
export async function layoutControlsReachable(
  s: ProductHarness,
  actor: string
) {
  const ui = await actorUi(s, actor);
  await reachSettingsByKeyboard(s, await actorPage(s, actor));
  for (const control of [Handles.settingsSound, Handles.settingsAbout]) {
    if (!(await ui.get(control).isVisible())) return false;
  }
  return operateSoundSwitch(s, actor);
}

async function reachSettingsByKeyboard(s: ProductHarness, page: HTMLElement) {
  const pending = new Set(offeredControls(page));
  if (pending.size === 0) throw new Error('Settings has no controls');
  keyboardToStart(page);
  for (
    let remaining = pending.size + 1;
    remaining > 0 && pending.size;
    remaining--
  ) {
    await pressTab(s, page);
    const focused = keyboardElement(page);
    if (focused !== null) pending.delete(focused);
  }
  if (pending.size > 0)
    throw new Error(
      'Keyboard cannot reach ' + Array.from(pending, describeControl).join(', ')
    );
}

async function operateSoundSwitch(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  const sound = ui.get(Handles.soundEffectsSwitch);
  const original = await readSoundsOn(s, actor);
  if ((await sound.attribute('aria-checked')) !== String(original))
    return false;
  for (const expected of [!original, original]) {
    await sound.tap({ timeoutMs: 1000 });
    await s.session.waitForIdle();
    if ((await sound.attribute('aria-checked')) !== String(expected))
      return false;
    if ((await readSoundsOn(s, actor)) !== expected) return false;
  }
  return true;
}
