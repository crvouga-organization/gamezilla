import type { World } from '@platform/browser-database-scenarios-harness/browser-world';
import { disturbing } from '@platform/browser-database-scenarios-harness/calm';
import {
  hasStyle,
  isWholeNumber,
  WORK_ACTIONS,
} from '@platform/browser-database-scenarios-harness/work-actions';
import {
  browserAction,
  busyAction,
  busyFault,
  LONGEST_PAUSE_MS,
  pause,
  shownThreads,
} from '@platform/browser-model-harness/tab-actions';
import {
  killTab,
  openTab,
  reloadTab,
} from '@platform/browser-model-harness/tab-moves';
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
import type { NativeApp } from './native-app';

const PAGE = 0;
const NO_ROOM = 0;
const LATEST_STATEMENT = 6;
const LONGEST_BUSY_MS = 9_000;

export type PhoneWorld = World & { readonly native: NativeApp };

function restartApp(world: PhoneWorld): void {
  killTab(world, PAGE);
  world.native.restart();
  openTab(world, PAGE);
}

function endPage(world: PhoneWorld): void {
  killTab(world, PAGE);
  openTab(world, PAGE);
}

const PHONE_TROUBLES: readonly CatalogAction<PhoneWorld>[] = [
  browserAction<PhoneWorld>({
    name: 'reloadPage',
    act: (world) => reloadTab(world, PAGE),
  }),
  browserAction<PhoneWorld>({ name: 'restartApp', weight: 2, act: restartApp }),
  browserAction<PhoneWorld>({ name: 'pageEnds', weight: 2, act: endPage }),
  busyAction<PhoneWorld>('pageIsBusy', shownThreads),
  busyAction<PhoneWorld>('nativeIsBusy', (world) => [world.native.thread()], 3),
  defineAction<PhoneWorld, [number, number]>({
    name: 'statementFails',
    enabled: (world) => !world.native.troubles.isStatementPending(),
    sample: () =>
      gen(fc.tuple(pause, fc.integer({ min: 1, max: LATEST_STATEMENT }))),
    act: async (world, thenMs, at) => {
      world.native.troubles.failStatement(thenMs, at);
      await world.session.advanceTime(thenMs);
    },
  }),
  browserAction<PhoneWorld>({
    name: 'databaseStaysClosed',
    enabled: (world) => !world.native.troubles.isOpeningPending(),
    act: (world, thenMs) => world.native.troubles.failOpening(thenMs),
  }),
  defineAction<PhoneWorld, [number, number]>({
    name: 'storageIsFull',
    sample: () => gen(fc.tuple(pause, fc.constant(NO_ROOM))),
    act: async (world, thenMs) => {
      world.native.troubles.limitTo(NO_ROOM, thenMs);
      await world.session.advanceTime(thenMs);
    },
  }),
  browserAction<PhoneWorld>({
    name: 'storageHasRoom',
    act: (world) => world.native.troubles.limitTo(null),
  }),
];

export const PHONE_ACTIONS: readonly CatalogAction<PhoneWorld>[] = [
  ...WORK_ACTIONS,
  ...PHONE_TROUBLES.map(disturbing),
];

export const PHONE_FAULTS: Readonly<Record<string, FaultSpec>> = {
  restartApp: {
    fault: 'process-restart',
    boundary: 'the phone app',
    level: 'ordinary',
    contract:
      'iOS may end an app at any moment, and a person may swipe it away. Everything that runs ends at once, and what was committed stays.',
  },
  pageEnds: {
    fault: 'process-restart',
    boundary: 'the web page of the phone app',
    level: 'ordinary',
    contract:
      'iOS may end the process that shows the web page while the app lives on. The app loads the page again, and its database stays as it was, with a transaction that nobody will end.',
  },
  pageIsBusy: {
    fault: 'latency',
    boundary: 'main thread of the web page',
    level: 'ordinary',
    contract:
      'Long work on the main thread holds back every answer of the database. They arrive afterwards in their order.',
  },
  nativeIsBusy: {
    fault: 'latency',
    boundary: 'database queue of the phone app',
    level: 'ordinary',
    contract:
      'Reading and writing files blocks the queue for as long as the storage needs. Requests wait in their order.',
  },
  statementFails: {
    fault: 'persistence-failure',
    boundary: 'file of the database',
    level: 'harsh',
    contract:
      'The storage may refuse to read or write a page. SQLite answers with an error and ends the open transaction on its own (SQLite, Response To Errors Within A Transaction).',
  },
  databaseStaysClosed: {
    fault: 'failed-request',
    boundary: 'file of the database',
    level: 'harsh',
    contract:
      'Until a phone was unlocked for the first time after it started, the files of an app cannot be opened.',
  },
  storageIsFull: {
    fault: 'resource-exhaustion',
    boundary: 'storage of the phone',
    level: 'harsh',
    contract:
      'A phone has a limited amount of storage. A commit above it is refused, SQLite undoes the transaction, and everything written before stays.',
  },
};

export const watchPhoneFaults = combineFaults<PhoneWorld>(
  ({ browser }) =>
    browser.troubles.recorder.watch(
      'statementFails',
      'databaseStaysClosed',
      'storageIsFull'
    ),
  directFaults<PhoneWorld>((world) => {
    const native = world.native;
    return {
      restartApp: { choices: [[0]], evidence: native.restarts() },
      pageEnds: { choices: [[0]], evidence: world.tally.pages },
      pageIsBusy: busyFault(world.browser, shownThreads(world)),
      nativeIsBusy: busyFault(world.browser, [native.thread()]),
    };
  })
);

const PAGE_WORK: ReadonlySet<string> = new Set(
  WORK_ACTIONS.map(({ name }) => name)
);

export function isPhoneStep({ action, args }: ScenarioStep): boolean {
  const [first, second, third] = args;
  if (PAGE_WORK.has(action))
    return (
      first === PAGE &&
      isWholeNumber(second, LONGEST_PAUSE_MS) &&
      hasStyle(action, third)
    );
  if (!isWholeNumber(first, LONGEST_PAUSE_MS)) return false;
  if (action === 'statementFails')
    return isWholeNumber(second, LATEST_STATEMENT, 1);
  if (action === 'storageIsFull') return second === NO_ROOM;
  return !action.endsWith('Busy') || isWholeNumber(second, LONGEST_BUSY_MS);
}
