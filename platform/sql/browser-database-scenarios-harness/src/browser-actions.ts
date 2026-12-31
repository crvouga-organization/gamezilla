import { tabsIn } from '@platform/browser-model-harness/browser-tabs';
import {
  amidLetters,
  MOST_DECISIONS,
  MOST_LETTERS,
} from '@platform/browser-model-harness/letters';
import { LATEST_ACCESS } from '@platform/browser-model-harness/origin-files';
import {
  aimedAt,
  browserAction,
  busyAction,
  LONGEST_PAUSE_MS,
  pause,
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
import { startClosing } from './app-page';
import {
  canDamageFile,
  canEvict,
  damageFile,
  databaseWorkersInUse,
  endBrowser,
  evictStorage,
  isFileHeld,
} from './browser-troubles';
import type { AppPage, World } from './browser-world';
import { TABS } from './browser-world';
import { disturbing, leaving, noticing } from './calm';
import { hasStyle, isWholeNumber, onApp, WORK_ACTIONS } from './work-actions';
import { isTransaction } from './work-ledger';

const CLOSING_MS = [0, 0, 1, 2, 5, 20, 1_100];
const LINGERING_MS = [3, 400, 6_000];
export const SPARE_BYTES = [0, 4_096, 20_000];

type Acting = CatalogAction<World>;

const KILLS: ReadonlySet<string> = new Set(['killTab', 'killOtherTabs']);
const LEAVES: ReadonlySet<string> = new Set([
  'closeOtherTabs',
  'closeTab',
  'reloadTab',
  'leaveTab',
  'goToSignIn',
]);

function workOfGuests({ tabs }: World) {
  return tabs.flatMap(({ at, app }) =>
    app === null || app.page.app.client.isOwner()
      ? []
      : [...app.calls.values()].map(({ what }) => ({ at, what }))
  );
}

const isAmidChange = (world: World): boolean =>
  workOfGuests(world).some(({ what }) => isTransaction(what));

function tabsAmidWork(world: World): readonly number[] {
  const { tabs } = world;
  const working = workOfGuests(world);
  if (working.length === 0) return [];
  const guests = new Set(working.map(({ at }) => at));
  const owners = tabs.flatMap(({ at, app }) =>
    app?.page.app.client.isOwner() === true ? [at] : []
  );
  return [...guests, ...owners, ...(isAmidChange(world) ? owners : [])];
}

export const STRIKE_AMID_LETTERS: ReadonlySet<string> = new Set([
  'closeOtherTabs',
  'closeTab',
  'reloadTab',
  'leaveTab',
  'hideTab',
  'killTab',
  'killOtherTabs',
  'freezeTab',
  'stopTimers',
]);

const strikingAnywhere = (one: Acting): Acting =>
  STRIKE_AMID_LETTERS.has(one.name)
    ? amidLetters(one, {
        work: (world) => tabsAmidWork(world).length > 0,
        decisions: isAmidChange,
      })
    : one;

const PEOPLE: readonly Acting[] = [
  ...visitingActions<AppPage, World>(tabsAmidWork),
  defineAction<World, [number, number, number]>({
    name: 'goToSignIn',
    enabled: (world) => tabsIn(world, ['shown']).length > 0,
    sample: (world) =>
      gen(
        fc.tuple(
          aimedAt(world, ['shown'], tabsAmidWork).tab,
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
  ...WORK_ACTIONS,
];

const TROUBLES: readonly Acting[] = [
  ...tabTroubles<AppPage, World>({}, tabsAmidWork),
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
  defineAction<World, [number, number]>({
    name: 'diskRefuses',
    enabled: ({ browser }) => !browser.files.disk.isRefusalPending(),
    sample: () =>
      gen(fc.tuple(pause, fc.integer({ min: 1, max: LATEST_ACCESS }))),
    act: async ({ browser, session }, thenMs, at) => {
      browser.files.disk.refuse(thenMs, at);
      await session.advanceTime(thenMs);
    },
  }),
  browserAction<World>({
    name: 'storageHasRoom',
    act: ({ browser }) => browser.files.limitTo(null),
  }),
  browserAction<World>({
    name: 'fileIsDamaged',
    weight: (world) => (isFileHeld(world) ? 1 : 10),
    enabled: canDamageFile,
    act: damageFile,
  }),
  browserAction<World>({
    name: 'storageIsEvicted',
    enabled: canEvict,
    act: evictStorage,
  }),
];

export const LEADER_ACTIONS: readonly Acting[] = [
  ...PEOPLE.map((one) =>
    LEAVES.has(one.name) ? leaving(one, 'says so') : noticing(one)
  ),
  ...TROUBLES.map((one) =>
    KILLS.has(one.name) ? leaving(one, 'is killed') : disturbing(one)
  ),
].map(strikingAnywhere);

const SHARED_WORKER_TROUBLES: readonly Acting[] = [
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

export const SHARED_WORKER_ACTIONS: readonly Acting[] = [
  ...LEADER_ACTIONS,
  ...SHARED_WORKER_TROUBLES.map(disturbing),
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
  diskRefuses: {
    fault: 'persistence-failure',
    boundary: 'private files of the site',
    level: 'harsh',
    contract:
      'A disk may refuse to read or write a block, once or for good. SQLite answers with an error and may end the open transaction on its own (SQLite, Response To Errors Within A Transaction).',
  },
  fileIsDamaged: {
    fault: 'persistence-failure',
    boundary: 'database file',
    level: 'extreme',
    contract:
      'A failing disk or a power loss can leave a file with a header that SQLite cannot read. Whoever had the file open ended with the power.',
  },
  storageIsEvicted: {
    fault: 'memory-loss',
    boundary: 'private files of the site',
    level: 'extreme',
    contract:
      'Without a promise to keep it, a browser may remove the storage of a site as soon as its last tab has ended. It removes all of it or nothing.',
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

const BROWSER_WIDE: ReadonlySet<string> = new Set([
  'endBrowser',
  'databaseWorkerFailsToLoad',
  'storageHasRoom',
  'fileIsDamaged',
  'storageIsEvicted',
  'sharedWorkerEnds',
  'sharedWorkerFailsToLoad',
]);

type Range = readonly [least: number, most: number];

const HOW_MUCH: Readonly<Record<string, Range>> = {
  storageIsFull: [0, 20_000],
  pageIsBusy: [0, 20_000],
  databaseWorkerIsBusy: [0, 20_000],
  sharedWorkerIsBusy: [0, 20_000],
  diskRefuses: [1, LATEST_ACCESS],
  handlesLinger: [0, 6_000],
};

const isCount = (value: unknown, most: number): boolean =>
  value === undefined || isWholeNumber(value, most);

function isHowOrWhen(action: string, [how, decisions]: unknown[]): boolean {
  if (action === 'goToSignIn') return isWholeNumber(how, 2_000);
  return STRIKE_AMID_LETTERS.has(action)
    ? isCount(how, MOST_LETTERS) && isCount(decisions, MOST_DECISIONS)
    : hasStyle(action, how);
}

export function isBrowserStep({ action, args }: ScenarioStep): boolean {
  const [first, second, ...others] = args;
  if (BROWSER_WIDE.has(action)) return isWholeNumber(first, LONGEST_PAUSE_MS);
  const range = HOW_MUCH[action];
  if (range !== undefined) {
    const [least, most] = range;
    return (
      isWholeNumber(first, LONGEST_PAUSE_MS) &&
      isWholeNumber(second, most, least)
    );
  }
  return (
    isWholeNumber(first, TABS - 1) &&
    isWholeNumber(second, LONGEST_PAUSE_MS) &&
    isHowOrWhen(action, others)
  );
}
