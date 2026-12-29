import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  bringToFront,
  nodeAttribute,
  shownText,
} from '@product/test-world-harness/observations';
import { nodeAt } from '@product/test-world-harness/ui-nodes';
import { tapSpaceBarControl } from './space-bar-gestures';

const STATUS = 'space-device-control-status';
const USE_DEVICE = 'space-use-this-device';
const HANDOFF_MS = 15_000;

export async function deviceControlStatus(s: ProductHarness, actor: string) {
  await bringToFront(s, actor);
  return nodeAttribute(s, actor, [STATUS], 'data-control');
}

export async function deviceControlExplanation(
  s: ProductHarness,
  actor: string
) {
  await bringToFront(s, actor);
  return shownText(s, actor, [STATUS]);
}

export const useThisDevice = scenarioAction({
  name: 'useThisDevice',
  act: async (s, actor: string) => {
    await bringToFront(s, actor);
    const button = nodeAt(s, actor, [USE_DEVICE]);
    if (button === null)
      throw new Error(`${actor} has no device handoff button`);
    if ((await button.attribute('disabled')) !== null) return;
    await tapSpaceBarControl(await actorUi(s, actor), USE_DEVICE, HANDOFF_MS);
  },
});

export async function useThisDeviceDisabled(s: ProductHarness, actor: string) {
  await bringToFront(s, actor);
  return (await nodeAttribute(s, actor, [USE_DEVICE], 'disabled')) !== null;
}

export const controlHere = scenarioAction({
  name: 'controlHere',
  act: async (s, actor: string) => {
    if ((await deviceControlStatus(s, actor)) !== 'following') return;
    await pollUntil(
      s,
      async () => ((await useThisDeviceDisabled(s, actor)) ? null : true),
      {
        maxMs: HANDOFF_MS,
        description: 'this device can take control',
      }
    );
    await Promise.resolve(useThisDevice.act(s, actor));
    await pollUntil(
      s,
      async () =>
        (await deviceControlStatus(s, actor)) === 'controlling' ? true : null,
      {
        maxMs: HANDOFF_MS,
        description: 'this device controls the space',
      }
    );
  },
});
