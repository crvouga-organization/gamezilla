import type { Tampering } from '@platform/browser-model-harness/browser';
import { openBrowser } from '@platform/browser-model-harness/browser';
import type { BrowserKind } from '@platform/browser-model-harness/browser-kinds';
import {
  CHROMIUM,
  FIREFOX,
  MOBILE_WEBKIT,
} from '@platform/browser-model-harness/browser-kinds';
import {
  closedTabs,
  openApps,
} from '@platform/browser-model-harness/browser-tabs';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { PaceName } from '@platform/browser-model-harness/pace';
import { PACE_NAMES, PACES } from '@platform/browser-model-harness/pace';
import { openTab } from '@platform/browser-model-harness/tab-moves';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { SQL_CLIENT_WEB_TARGET } from '@platform/sql-client-harness/system';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { decidesAboutChange, noticingWork } from './begun-work';
import {
  faultsOf,
  isBrowserStep,
  LEADER_ACTIONS,
  SHARED_WORKER_ACTIONS,
  SPARE_BYTES,
} from './browser-actions';
import { BROWSER_INVARIANTS } from './browser-invariants';
import { DATABASE, loadPage } from './browser-page';
import { settleBrowser } from './browser-recovery';
import { watchDatabaseFaults } from './browser-troubles';
import type { World } from './browser-world';
import { emptyBooks, TABS } from './browser-world';
import { databasePrograms } from './database-programs';
import { keptRowsReader } from './kept-rows';
import { loadApp } from './load-app';
import type { ProductScripts } from './product-scripts';
import { bundleProductScripts } from './product-scripts';

const FEW = ['no', 'one', 'two', 'many'];
const LOADS_WITHIN_MS = 2_000;

type Start = Pick<BrowserKind, 'announcesFreezing' | 'announcesClosing'> & {
  readonly tabs: number;
  readonly mobileWebKit?: boolean;
  readonly pace?: PaceName;
  readonly spareBytes?: number | null;
  readonly isLoaded?: boolean;
};

function kindOf(
  { announcesFreezing, announcesClosing, mobileWebKit, pace = 'even' }: Start,
  hasSharedWorkers: boolean
): BrowserKind {
  if (mobileWebKit)
    return { ...MOBILE_WEBKIT, hasSharedWorkers, pace: PACES[pace] };
  const likely = announcesFreezing ? CHROMIUM : FIREFOX;
  return {
    ...likely,
    announcesClosing,
    hasSharedWorkers,
    pace: PACES[pace],
  };
}

export type BrowserParts = {
  readonly id?: string;
  readonly without?: string;
  readonly scripts: ProductScripts;
  readonly tampering?: () => Partial<Tampering>;
};

export function startWorld(
  session: Session,
  { scripts, tampering = () => ({}) }: BrowserParts,
  {
    tabs,
    kind,
    spareBytes = null,
  }: Pick<Start, 'tabs' | 'spareBytes'> & { readonly kind: BrowserKind }
): World {
  const books = emptyBooks();
  const browser = openBrowser(session, {
    kind,
    programs: databasePrograms(scripts),
    decides: decidesAboutChange,
    tampering: () => {
      const { toDatabaseWorker, ...others } = tampering();
      return {
        ...others,
        toDatabaseWorker: noticingWork(books.begun, toDatabaseWorker),
      };
    },
  });
  const sharedWorkers = createSharedWorkers(browser);
  const parts = { browser, sharedWorkers, scripts };
  const world: World = {
    session,
    browser,
    sharedWorkers,
    native: null,
    tabs: closedTabs(TABS),
    kept: keptRowsReader(browser.files, DATABASE),
    load: (tab) => loadApp(world, tab, (how) => loadPage(parts, how)),
    ...books,
  };
  if (spareBytes !== null) browser.files.limitTo(spareBytes);
  for (let at = 0; at < tabs; at += 1) openTab(world, at);
  return world;
}

const few = (count: number): string => FEW[Math.min(count, 3)] ?? 'many';

function observeWorld(world: World): Observation {
  const { tabs, browser, sharedWorkers, ledger } = world;
  const [first, second, third] = tabs.map(({ state, app }) => {
    if (app === null) return state;
    const role = app.page.app.client.isOwner() ? 'owner' : 'guest';
    return `${state} ${role}, ${few(app.calls.size)} waiting`;
  });
  const { state, rows } = world.kept();
  return {
    first,
    second,
    third,
    file: `${state} with ${few(rows.length)} rows`,
    workers: few(browser.workers.size),
    sharedWorkers: few(sharedWorkers.threads().length),
    losses: few(ledger.losses.length),
    heard: openApps(world).some(({ announced }) => announced.heard > 0),
  };
}

const STARTS = fc.record({
  tabs: fc.oneof(
    fc.integer({ min: 0, max: TABS }),
    fc.integer({ min: 2, max: TABS }),
    fc.constant(TABS)
  ),
  mobileWebKit: fc.boolean(),
  announcesFreezing: fc.boolean(),
  announcesClosing: fc.boolean(),
  pace: fc.constantFrom(...PACE_NAMES),
  spareBytes: fc.oneof(
    { weight: 5, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: fc.constantFrom(...SPARE_BYTES) }
  ),
  isLoaded: fc.constantFrom(false, true, true),
});

export function browserTarget(
  name: 'shared-worker' | 'leader-election',
  parts: BrowserParts
): ScenarioTarget {
  const hasSharedWorkers = name === 'shared-worker';
  const actions = hasSharedWorkers ? SHARED_WORKER_ACTIONS : LEADER_ACTIONS;
  const system = defineSystem<World, Start>({
    name: 'browser-database',
    args: { tabs: 1, announcesFreezing: true, announcesClosing: true },
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
    create: async (session, start) => {
      const world = startWorld(session, parts, {
        tabs: start.tabs,
        spareBytes: start.spareBytes ?? null,
        kind: kindOf(start, hasSharedWorkers),
      });
      if (start.isLoaded === true) await session.advanceTime(LOADS_WITHIN_MS);
      return world;
    },
    actions,
  });
  return systemTarget<World>({
    id: parts.id ?? `browser-database/${name}`,
    title: hasSharedWorkers
      ? 'The local database of a browser whose tabs meet in a shared worker'
      : 'The local database of a browser whose tabs elect a leader',
    domain: 'persistence',
    sources: [
      'platform/sql/sql-client-sqlite-web-client',
      'platform/sql/sql-client-sqlite-web-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'The real scripts of the page, the shared worker and the SQLite worker, with the real SQLite and its file layer, each in a scope of its own. Only the browser is simulated: threads, ports, channels, locks and private files.',
    system,
    accepts: isBrowserStep,
    inputs: STARTS,
    faults: faultsOf(actions),
    watchFaults: watchDatabaseFaults,
    invariants: BROWSER_INVARIANTS.filter(({ id }) => id !== parts.without),
    observe: observeWorld,
    settle: settleBrowser,
    elapse: { minMs: 10, maxMs: 60_000 },
    maxSteps: 14,
  });
}

const scripts = await bundleProductScripts();

export const BROWSER_DATABASE_TARGETS: readonly ScenarioTarget[] = [
  browserTarget('shared-worker', { scripts }),
  browserTarget('leader-election', { scripts }),
  SQL_CLIENT_WEB_TARGET,
];
