import {
  AWAKE,
  tabAt,
  tabsIn,
} from '@platform/browser-model-harness/browser-tabs';
import {
  pause,
  tabAction,
  tabTroubles,
  visitingActions,
} from '@platform/browser-model-harness/tab-actions';
import {
  areaFaults,
  areaTroubles,
  GENTLY,
  isTroubleStep,
  isWholeNumber,
  watchAreaEffects,
} from '@platform/browser-scenarios-harness/area-troubles';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { addNote, signIn } from './device-work';
import type { DeviceApp, DeviceWorld } from './device-world';
import { forgetEverything, forgetUnsaved } from './device-world';

const INNER_PAUSES_MS = [0, 0, 1, 5, 60, 12_000];
const onTab = tabAction<DeviceApp, DeviceWorld>;

const signing = (how: 'in' | 'out') => (world: DeviceWorld, at: number) => {
  const { app } = tabAt(world, at);
  if (app !== null) signIn(world, app, how);
};

export const DEVICE_ACTIONS: readonly CatalogAction<DeviceWorld>[] = [
  ...visitingActions<DeviceApp, DeviceWorld>(),
  defineAction<DeviceWorld, [number, number, number]>({
    name: 'addNote',
    weight: 5,
    enabled: (world) => tabsIn(world, AWAKE).length > 0,
    sample: (world) =>
      gen(
        fc.tuple(
          fc.constantFrom(...tabsIn(world, AWAKE)),
          pause,
          fc.constantFrom(...INNER_PAUSES_MS)
        )
      ),
    act: async (world, at, thenMs, innerMs) => {
      const { app } = tabAt(world, at);
      if (app !== null) addNote(world, app, innerMs);
      await world.session.advanceTime(thenMs);
    },
  }),
  onTab({ name: 'signIn', on: AWAKE, weight: 3, act: signing('in') }),
  onTab({ name: 'signOut', on: AWAKE, weight: 2, act: signing('out') }),
  ...tabTroubles<DeviceApp, DeviceWorld>(GENTLY),
  ...areaTroubles<DeviceApp, DeviceWorld>({
    unsaved: forgetUnsaved,
    everything: forgetEverything,
  }),
];

export const watchDeviceFaults = combineFaults<DeviceWorld>(
  watchAreaEffects(),
  directFaults<DeviceWorld>(areaFaults)
);

export function isDeviceStep(step: ScenarioStep): boolean {
  return (
    isTroubleStep(step) &&
    (step.action !== 'addNote' || isWholeNumber(step.args[2], 12_000))
  );
}
