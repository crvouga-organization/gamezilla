import {
  AWAKE,
  tabAt,
  tabsIn,
} from '@platform/browser-model-harness/browser-tabs';
import {
  tabFaults,
  watchBrowserEffects,
} from '@platform/browser-model-harness/lifecycle-faults';
import {
  browserAction,
  LONGEST_PAUSE_MS,
  pause,
  tabAction,
  tabTroubles,
  visitingActions,
} from '@platform/browser-model-harness/tab-actions';
import { killTab } from '@platform/browser-model-harness/tab-moves';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import { addNote, signIn } from './device-work';
import type { DeviceApp, DeviceWorld } from './device-world';
import { forgetEverything, forgetUnsaved, TABS } from './device-world';

const INNER_PAUSES_MS = [0, 0, 1, 5, 60, 12_000];
const SPARE_CHARACTERS = [0, 3, 40];
const GENTLY = { hiddenMs: 1_000, lastMessagesMs: 2 };
const onTab = tabAction<DeviceApp, DeviceWorld>;

const isEverythingClosed = ({ tabs }: DeviceWorld): boolean =>
  tabs.every(({ state }) => state === 'closed');

const valuesKept = ({ browser }: DeviceWorld): number =>
  browser.deviceArea.values().size;

function closeEverything(world: DeviceWorld): void {
  for (const { at } of world.tabs) killTab(world, at);
}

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
  browserAction<DeviceWorld>({
    name: 'endBrowser',
    enabled: (world) => !isEverythingClosed(world),
    act: (world) => {
      closeEverything(world);
      forgetUnsaved(world);
    },
  }),
  defineAction<DeviceWorld, [number, number]>({
    name: 'areaIsFull',
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...SPARE_CHARACTERS))),
    act: async ({ browser, session }, thenMs, spare) => {
      browser.deviceArea.limitTo(spare, thenMs);
      await session.advanceTime(thenMs);
    },
  }),
  browserAction<DeviceWorld>({
    name: 'areaHasRoom',
    act: ({ browser }) => browser.deviceArea.limitTo(null),
  }),
  browserAction<DeviceWorld>({
    name: 'areaIsEvicted',
    enabled: (world) => valuesKept(world) > 0,
    act: (world) => {
      closeEverything(world);
      forgetEverything(world);
    },
  }),
];

export const watchDeviceFaults = combineFaults<DeviceWorld>(
  watchBrowserEffects(() => ['areaIsFull'], GENTLY),
  directFaults<DeviceWorld>((world) => {
    const count = valuesKept(world);
    return {
      ...tabFaults(world),
      areaIsEvicted: { choices: count > 0 ? [[0]] : [], evidence: count },
    };
  })
);

const PAGE_LIFECYCLE = 'https://wicg.github.io/page-lifecycle/';
const STORAGE = 'https://html.spec.whatwg.org/multipage/webstorage.html';

export const DEVICE_FAULTS: Readonly<Record<string, FaultSpec>> = {
  killTab: {
    fault: 'process-restart',
    boundary: 'a browser tab',
    level: 'ordinary',
    contract: `A browser may discard a tab without telling the page (${PAGE_LIFECYCLE}). Its locks are released and what it wrote stays.`,
  },
  killOtherTabs: {
    fault: 'process-restart',
    boundary: 'the process of several browser tabs',
    level: 'harsh',
    contract:
      'Above its process limit Chromium runs the tabs of a site in one process, and all of them end with it at the same moment (Chromium, Process Model and Site Isolation).',
  },
  freezeTab: {
    fault: 'lifecycle-race',
    boundary: 'a browser tab in the background',
    level: 'ordinary',
    contract: `A tab in the background can stop running (${PAGE_LIFECYCLE}). Only Chrome tells the page before, and every browser first leaves it hidden for some seconds and delivers what is already on its way.`,
  },
  stopTimers: {
    fault: 'lifecycle-race',
    boundary: 'a browser tab in the background',
    level: 'ordinary',
    contract:
      'Chrome freezes a tab in the background: its timers stop, and messages still arrive. Proven by the contract case lifecycle/a-frozen-tab-stops.',
  },
  pageIsBusy: {
    fault: 'latency',
    boundary: 'main thread of a page',
    level: 'ordinary',
    contract:
      'Long work on the main thread holds back every message and timer of that page. They run afterwards in their order.',
  },
  endBrowser: {
    fault: 'process-restart',
    boundary: 'the browser',
    level: 'harsh',
    contract:
      'Chromium and Firefox write the device area to disk some seconds later. A browser that is killed forgets the newest values. Proven by the contract case storage/a-killed-browser-may-forget-the-newest.',
  },
  areaIsFull: {
    fault: 'resource-exhaustion',
    boundary: 'device area',
    level: 'harsh',
    contract: `A write that does not fit is refused with QuotaExceededError, and everything written before stays (${STORAGE}).`,
  },
  areaIsEvicted: {
    fault: 'memory-loss',
    boundary: 'device area',
    level: 'extreme',
    contract:
      'Without a promise to keep it, a browser may remove the storage of a site once all of its tabs are closed (https://storage.spec.whatwg.org/#usage-and-quota). Safari does so after seven days without a visit.',
  },
};

const BROWSER_WIDE: ReadonlySet<string> = new Set([
  'endBrowser',
  'areaHasRoom',
  'areaIsEvicted',
]);

const isWholeNumber = (value: unknown, most: number): boolean =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= most;

export function isDeviceStep({ action, args }: ScenarioStep): boolean {
  const [first, second, third] = args;
  if (BROWSER_WIDE.has(action)) return isWholeNumber(first, LONGEST_PAUSE_MS);
  if (action === 'pageIsBusy' || action === 'areaIsFull')
    return (
      isWholeNumber(first, LONGEST_PAUSE_MS) && isWholeNumber(second, 20_000)
    );
  return (
    isWholeNumber(first, TABS - 1) &&
    isWholeNumber(second, LONGEST_PAUSE_MS) &&
    (action !== 'addNote' || isWholeNumber(third, 12_000))
  );
}
