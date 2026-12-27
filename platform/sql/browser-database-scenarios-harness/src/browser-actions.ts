import { AWAKE, tabAt } from '@platform/browser-model-harness/browser-tabs';
import {
  browserAction,
  busyAction,
  LONGEST_PAUSE_MS,
  pause,
  tabAction,
  tabsIn,
  tabTroubles,
  visitingActions,
} from '@platform/browser-model-harness/tab-actions';
import { leaveTab } from '@platform/browser-model-harness/tab-moves';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import fc from 'fast-check';
import type { Plan } from './app-page';
import {
  startClearing,
  startClosing,
  startLook,
  startReset,
  startWork,
} from './app-page';
import {
  canDamageFile,
  canEvict,
  damageFile,
  databaseWorkersInUse,
  endBrowser,
  evictStorage,
} from './browser-troubles';
import type { AppPage, World } from './browser-world';
import { TABS } from './browser-world';

const INNER_PAUSES_MS = [0, 1, 5, 60, 12_000];
const CLOSING_MS = [0, 0, 1, 2, 5, 20, 1_100];
const LINGERING_MS = [3, 400, 6_000];
const SPARE_BYTES = [0, 4_096, 20_000];

const innerPause = fc.constantFrom(...INNER_PAUSES_MS);
const several = fc.integer({ min: 2, max: 3 });

type Acting = CatalogAction<World>;

const onTab = tabAction<AppPage, World>;

type Style = Pick<Plan, 'parts' | 'how' | 'pauseMs'>;

const ONE_SAVE: Plan = {
  kind: 'save',
  parts: 1,
  how: 'alone',
  pauseMs: 0,
  looksFirst: false,
};

function workAction(how: {
  readonly name: string;
  readonly weight: number;
  readonly kind: Plan['kind'];
  readonly looksFirst?: boolean;
  readonly styles: fc.Arbitrary<Style>;
}): Acting {
  return defineAction<World, [number, number, Style]>({
    name: how.name,
    weight: how.weight,
    enabled: (world) => tabsIn(world, AWAKE).length > 0,
    sample: (world) =>
      gen(
        fc.tuple(fc.constantFrom(...tabsIn(world, AWAKE)), pause, how.styles)
      ),
    act: async (world, at, thenMs, style) => {
      const { app } = tabAt(world, at);
      if (app !== null)
        startWork(world, app, {
          ...style,
          kind: how.kind,
          looksFirst: how.looksFirst ?? false,
        });
      await world.session.advanceTime(thenMs);
    },
  });
}

const onApp =
  (start: (world: World, app: AppPage) => void) =>
  (world: World, at: number): void => {
    const { app } = tabAt(world, at);
    if (app !== null) start(world, app);
  };

const PEOPLE: readonly Acting[] = [
  ...visitingActions<AppPage, World>(),
  defineAction<World, [number, number, number]>({
    name: 'goToSignIn',
    enabled: (world) => tabsIn(world, ['shown']).length > 0,
    sample: (world) =>
      gen(
        fc.tuple(
          fc.constantFrom(...tabsIn(world, ['shown'])),
          pause,
          fc.constantFrom(...CLOSING_MS)
        )
      ),
    act: async (world, at, thenMs, closingMs) => {
      onApp(startClosing)(world, at);
      await world.session.advanceTime(closingMs);
      leaveTab(world, at);
      await world.session.advanceTime(thenMs);
    },
  }),
  onTab({ name: 'look', on: AWAKE, act: onApp(startLook) }),
  onTab({ name: 'resetDatabase', on: AWAKE, act: onApp(startReset) }),
  onTab({ name: 'clearLocalData', on: AWAKE, act: onApp(startClearing) }),
  onTab({
    name: 'save',
    on: AWAKE,
    weight: 5,
    act: onApp((world, app) => startWork(world, app, ONE_SAVE)),
  }),
  workAction({
    name: 'saveTogether',
    weight: 4,
    kind: 'transaction',
    styles: fc.record({
      parts: several,
      how: fc.constantFrom('one by one', 'at once', 'batch'),
      pauseMs: innerPause,
    }),
  }),
  workAction({
    name: 'saveUrgently',
    weight: 3,
    kind: 'urgent',
    styles: fc.record({
      parts: several,
      how: fc.constantFrom('at once', 'batch'),
      pauseMs: fc.constant(0),
    }),
  }),
  workAction({
    name: 'readThenSave',
    weight: 3,
    kind: 'transaction',
    looksFirst: true,
    styles: fc.record({
      parts: several,
      how: fc.constantFrom('one by one', 'at once'),
      pauseMs: innerPause,
    }),
  }),
  workAction({
    name: 'giveUp',
    weight: 1,
    kind: 'given up',
    styles: fc.record({
      parts: several,
      how: fc.constantFrom('one by one', 'at once', 'batch'),
      pauseMs: innerPause,
    }),
  }),
  workAction({
    name: 'breakOff',
    weight: 1,
    kind: 'broken',
    styles: fc.record({
      parts: several,
      how: fc.constantFrom('one by one', 'at once', 'batch'),
      pauseMs: innerPause,
    }),
  }),
];

const TROUBLES: readonly Acting[] = [
  ...tabTroubles<AppPage, World>(),
  browserAction<World>({
    name: 'endBrowser',
    enabled: ({ tabs }) => tabs.some(({ state }) => state !== 'closed'),
    act: endBrowser,
  }),
  busyAction('databaseWorkerIsBusy', databaseWorkersInUse, 3),
  browserAction<World>({
    name: 'databaseWorkerFailsToLoad',
    enabled: ({ browser }) => !browser.troubles.databaseLoad.pending(),
    act: ({ browser }, thenMs) => browser.troubles.databaseLoad.arm(thenMs),
  }),
  defineAction<World, [number, number]>({
    name: 'handlesLinger',
    enabled: ({ browser }) => browser.troubles.linger === null,
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...LINGERING_MS))),
    act: async ({ browser, session }, thenMs, ms) => {
      if (ms > 0) browser.troubles.linger = [thenMs, ms];
      await session.advanceTime(thenMs);
    },
  }),
  defineAction<World, [number, number]>({
    name: 'storageIsFull',
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...SPARE_BYTES))),
    act: async ({ browser, session }, thenMs, spareBytes) => {
      browser.files.limitTo(spareBytes, thenMs);
      await session.advanceTime(thenMs);
    },
  }),
  browserAction<World>({
    name: 'storageHasRoom',
    act: ({ browser }) => browser.files.limitTo(null),
  }),
  browserAction<World>({
    name: 'fileIsDamaged',
    weight: 60,
    enabled: canDamageFile,
    act: damageFile,
  }),
  browserAction<World>({
    name: 'storageIsEvicted',
    weight: 8,
    enabled: canEvict,
    act: evictStorage,
  }),
];

export const LEADER_ACTIONS: readonly Acting[] = [...PEOPLE, ...TROUBLES];

export const SHARED_WORKER_ACTIONS: readonly Acting[] = [
  ...LEADER_ACTIONS,
  busyAction('sharedWorkerIsBusy', ({ sharedWorkers }) =>
    sharedWorkers.threads()
  ),
  browserAction<World>({
    name: 'sharedWorkerEnds',
    weight: 8,
    enabled: ({ sharedWorkers }) => sharedWorkers.threads().length > 0,
    act: ({ browser, sharedWorkers }) => {
      browser.troubles.endedSharedWorkers += 1;
      for (const thread of sharedWorkers.threads()) thread.end();
    },
  }),
  browserAction<World>({
    name: 'sharedWorkerFailsToLoad',
    enabled: ({ browser }) => !browser.troubles.sharedLoad.pending(),
    act: ({ browser }, thenMs) => browser.troubles.sharedLoad.arm(thenMs),
  }),
];

const HTML = 'HTML Standard, workers and page lifecycle';

const BROWSER_FAULTS: Readonly<Record<string, FaultSpec>> = {
  killTab: {
    fault: 'process-restart',
    boundary: 'a browser tab',
    level: 'ordinary',
    contract:
      'A browser or a phone may end a tab without telling the page. Its workers end with it, its locks are released, and its messages that were sent still arrive.',
  },
  freezeTab: {
    fault: 'lifecycle-race',
    boundary: 'a browser tab in the background',
    level: 'ordinary',
    contract:
      'A tab in the background can stop running with everything it holds. Chrome tells the page first, Safari does not. Messages and timers wait until the person returns.',
  },
  stopTimers: {
    fault: 'lifecycle-race',
    boundary: 'a browser tab in the background',
    level: 'ordinary',
    contract:
      'Chrome freezes a tab in the background: its timers stop, while messages from other tabs and workers still arrive (Page Lifecycle, observed in Chromium 149).',
  },
  endBrowser: {
    fault: 'process-restart',
    boundary: 'the browser',
    level: 'ordinary',
    contract:
      'A browser can crash or be ended by the system. Everything that runs ends at once, and what was written to its storage stays.',
  },
  pageIsBusy: {
    fault: 'latency',
    boundary: 'main thread of a page',
    level: 'ordinary',
    contract:
      'Long work on the main thread holds back every message and timer of that page. They run afterwards in their order.',
  },
  databaseWorkerIsBusy: {
    fault: 'latency',
    boundary: 'SQLite worker',
    level: 'ordinary',
    contract:
      'Reading and writing files blocks the worker for as long as the disk needs. Requests wait in their order.',
  },
  databaseWorkerFailsToLoad: {
    fault: 'failed-request',
    boundary: 'script of the SQLite worker',
    level: 'harsh',
    contract:
      'A script can fail to load without a network or during a release. The page gets an error event.',
  },
  handlesLinger: {
    fault: 'delayed-acknowledgement',
    boundary: 'file handles of a worker that ended',
    level: 'ordinary',
    contract:
      'The browser releases the file handles of an ended worker some time after it ended. Until then nobody else can open the files.',
  },
  storageIsFull: {
    fault: 'resource-exhaustion',
    boundary: 'private files of the site',
    level: 'harsh',
    contract:
      'A site has a limited amount of storage. A write above it is refused, and everything written before stays.',
  },
  fileIsDamaged: {
    fault: 'persistence-failure',
    boundary: 'database file',
    level: 'extreme',
    contract:
      'A failing disk or a power loss can leave a file with a header that SQLite cannot read.',
  },
  storageIsEvicted: {
    fault: 'memory-loss',
    boundary: 'private files of the site',
    level: 'extreme',
    contract:
      'Without a promise to keep it, a browser may remove the storage of a site that is not open. It removes all of it or nothing.',
  },
  sharedWorkerIsBusy: {
    fault: 'latency',
    boundary: 'shared worker',
    level: 'harsh',
    contract:
      'A browser runs a shared worker with low priority or suspends it. Messages to it wait in their order.',
  },
  sharedWorkerEnds: {
    fault: 'process-restart',
    boundary: 'shared worker',
    level: 'extreme',
    contract: `A shared worker ends with the process that hosts it, while pages in other processes stay (${HTML}).`,
  },
  sharedWorkerFailsToLoad: {
    fault: 'failed-request',
    boundary: 'script of the shared worker',
    level: 'harsh',
    contract:
      'A script can fail to load without a network or during a release. The page gets an error event.',
  },
};

export function faultsOf(
  actions: readonly Acting[]
): Readonly<Record<string, FaultSpec>> {
  const names = new Set(actions.map(({ name }) => name));
  return Object.fromEntries(
    Object.entries(BROWSER_FAULTS).filter(([name]) => names.has(name))
  );
}

const isWholeNumber = (value: unknown, most: number, least = 0): boolean =>
  Number.isInteger(value) && Number(value) >= least && Number(value) <= most;

const TRANSACTIONS: ReadonlySet<string> = new Set([
  'saveTogether',
  'saveUrgently',
  'readThenSave',
  'giveUp',
  'breakOff',
]);

const BROWSER_WIDE: ReadonlySet<string> = new Set([
  'endBrowser',
  'databaseWorkerFailsToLoad',
  'storageHasRoom',
  'fileIsDamaged',
  'storageIsEvicted',
  'sharedWorkerEnds',
  'sharedWorkerFailsToLoad',
]);

function isStyle(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'parts' in value &&
    'pauseMs' in value &&
    isWholeNumber(value.parts, 3, 2) &&
    isWholeNumber(value.pauseMs, 12_000)
  );
}

function isLastPart(action: string, value: unknown): boolean {
  if (TRANSACTIONS.has(action)) return isStyle(value);
  return action !== 'goToSignIn' || isWholeNumber(value, 2_000);
}

export function isBrowserStep({ action, args }: ScenarioStep): boolean {
  const [first, second, third] = args;
  if (BROWSER_WIDE.has(action)) return isWholeNumber(first, LONGEST_PAUSE_MS);
  if (action === 'storageIsFull' || action.endsWith('Busy'))
    return (
      isWholeNumber(first, LONGEST_PAUSE_MS) && isWholeNumber(second, 20_000)
    );
  if (action === 'handlesLinger')
    return (
      isWholeNumber(first, LONGEST_PAUSE_MS) && isWholeNumber(second, 6_000)
    );
  return (
    isWholeNumber(first, TABS - 1) &&
    isWholeNumber(second, LONGEST_PAUSE_MS) &&
    isLastPart(action, third)
  );
}
