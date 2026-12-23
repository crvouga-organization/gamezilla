import type { ScenarioStep } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type { FaultSpec } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { CatalogAction } from '@pkgs/harness-root-shared-ts/effect';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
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
import type { AppPage, TabState, World } from './browser-world';
import { TABS } from './browser-world';
import {
  closeTab,
  freezeTab,
  hideTab,
  killTab,
  leaveTab,
  openTab,
  reloadTab,
  showTab,
  tabAt,
} from './tabs';

const PAUSES_MS = [0, 0, 1, 2, 3, 5, 8, 13, 40, 300, 2_000];
const INNER_PAUSES_MS = [0, 1, 5, 60, 12_000];
const CLOSING_MS = [0, 0, 1, 2, 5, 20, 1_100];
const BUSY_MS = [5, 60, 700, 4_000, 9_000];
const LINGERING_MS = [3, 400, 6_000];
const SPARE_BYTES = [0, 4_096, 20_000];
const AWAKE: readonly TabState[] = ['shown', 'hidden'];
const OPEN: readonly TabState[] = ['shown', 'hidden', 'frozen', 'left'];
const AWAY: readonly TabState[] = ['hidden', 'frozen', 'left'];

const pause = fc.constantFrom(...PAUSES_MS);
const innerPause = fc.constantFrom(...INNER_PAUSES_MS);
const several = fc.integer({ min: 2, max: 3 });

type Weight = number | ((world: World) => number);
type Acting = CatalogAction<World>;

function browserAction(how: {
  readonly name: string;
  readonly weight?: Weight;
  readonly enabled?: (world: World) => boolean;
  readonly act: (world: World) => void;
}): Acting {
  return defineAction<World, [number]>({
    ...how,
    sample: () => gen(fc.tuple(pause)),
    act: async (world, thenMs) => {
      how.act(world);
      await world.session.advanceTime(thenMs);
    },
  });
}

const tabsIn = (
  { tabs }: World,
  states: readonly TabState[]
): readonly number[] =>
  tabs.flatMap(({ at, state }) => (states.includes(state) ? [at] : []));

function tabAction(how: {
  readonly name: string;
  readonly weight?: Weight;
  readonly on: readonly TabState[];
  readonly act: (world: World, at: number) => void;
}): Acting {
  return defineAction<World, [number, number]>({
    name: how.name,
    weight: how.weight ?? 1,
    enabled: (world) => tabsIn(world, how.on).length > 0,
    sample: (world) =>
      gen(fc.tuple(fc.constantFrom(...tabsIn(world, how.on)), pause)),
    act: async (world, at, thenMs) => {
      how.act(world, at);
      await world.session.advanceTime(thenMs);
    },
  });
}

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

function busyAction(
  name: string,
  busy: (world: World) => readonly { keepBusy: (ms: number) => void }[],
  weight = 1
): Acting {
  return defineAction<World, [number, number]>({
    name,
    weight,
    enabled: (world) => busy(world).length > 0,
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...BUSY_MS))),
    act: async (world, thenMs, ms) => {
      for (const thread of busy(world)) thread.keepBusy(ms);
      await world.session.advanceTime(thenMs);
    },
  });
}

const PEOPLE: readonly Acting[] = [
  tabAction({
    name: 'openTab',
    on: ['closed'],
    weight: ({ tabs }) =>
      tabs.every(({ state }) => state === 'closed') ? 12 : 3,
    act: openTab,
  }),
  tabAction({ name: 'closeTab', on: OPEN, act: closeTab }),
  tabAction({ name: 'reloadTab', on: ['shown'], act: reloadTab }),
  tabAction({ name: 'hideTab', on: ['shown'], weight: 2, act: hideTab }),
  tabAction({ name: 'leaveTab', on: ['shown'], act: leaveTab }),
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
  tabAction({ name: 'returnToTab', on: AWAY, weight: 3, act: showTab }),
  tabAction({ name: 'look', on: AWAKE, act: onApp(startLook) }),
  tabAction({ name: 'resetDatabase', on: AWAKE, act: onApp(startReset) }),
  tabAction({ name: 'clearLocalData', on: AWAKE, act: onApp(startClearing) }),
  tabAction({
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
  tabAction({ name: 'killTab', on: OPEN, weight: 2, act: killTab }),
  tabAction({ name: 'freezeTab', on: AWAKE, weight: 2, act: freezeTab }),
  defineAction<World, [number, number]>({
    name: 'stopTimers',
    enabled: (world) =>
      world.browser.kind.announcesFreezing && tabsIn(world, AWAKE).length > 0,
    sample: (world) =>
      gen(fc.tuple(fc.constantFrom(...tabsIn(world, AWAKE)), pause)),
    act: async (world, at, thenMs) => {
      freezeTab(world, at, 'timers');
      await world.session.advanceTime(thenMs);
    },
  }),
  browserAction({
    name: 'endBrowser',
    enabled: ({ tabs }) => tabs.some(({ state }) => state !== 'closed'),
    act: endBrowser,
  }),
  busyAction('pageIsBusy', ({ tabs }) =>
    tabs.flatMap(({ app, state }) =>
      app !== null && state === 'shown' ? [app.page.thread] : []
    )
  ),
  busyAction('databaseWorkerIsBusy', databaseWorkersInUse, 3),
  browserAction({
    name: 'databaseWorkerFailsToLoad',
    enabled: ({ browser }) => browser.troubles.failingWorkers === 0,
    act: ({ browser }) => {
      browser.troubles.failingWorkers = 1;
    },
  }),
  defineAction<World, [number, number]>({
    name: 'handlesLinger',
    enabled: ({ browser }) => browser.troubles.handlesLingerMs === 0,
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...LINGERING_MS))),
    act: async ({ browser, session }, thenMs, ms) => {
      browser.troubles.handlesLingerMs = ms;
      await session.advanceTime(thenMs);
    },
  }),
  defineAction<World, [number, number]>({
    name: 'storageIsFull',
    sample: () => gen(fc.tuple(pause, fc.constantFrom(...SPARE_BYTES))),
    act: async ({ browser, session }, thenMs, spareBytes) => {
      browser.files.limitTo(spareBytes);
      await session.advanceTime(thenMs);
    },
  }),
  browserAction({
    name: 'storageHasRoom',
    act: ({ browser }) => browser.files.limitTo(null),
  }),
  browserAction({
    name: 'fileIsDamaged',
    weight: 60,
    enabled: canDamageFile,
    act: damageFile,
  }),
  browserAction({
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
  browserAction({
    name: 'sharedWorkerEnds',
    weight: 8,
    enabled: ({ sharedWorkers }) => sharedWorkers.threads().length > 0,
    act: ({ browser, sharedWorkers }) => {
      browser.troubles.endedSharedWorkers += 1;
      for (const thread of sharedWorkers.threads()) thread.end();
    },
  }),
  browserAction({
    name: 'sharedWorkerFailsToLoad',
    enabled: ({ browser }) => browser.troubles.failingSharedWorkers === 0,
    act: ({ browser }) => {
      browser.troubles.failingSharedWorkers = 1;
    },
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
  if (BROWSER_WIDE.has(action)) return isWholeNumber(first, 2_000);
  if (action === 'storageIsFull' || action.endsWith('Busy'))
    return isWholeNumber(first, 2_000) && isWholeNumber(second, 20_000);
  if (action === 'handlesLinger')
    return isWholeNumber(first, 2_000) && isWholeNumber(second, 6_000);
  return (
    isWholeNumber(first, TABS - 1) &&
    isWholeNumber(second, 2_000) &&
    isLastPart(action, third)
  );
}
