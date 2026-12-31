import { join } from 'node:path';
import { closedTabs } from '@platform/browser-model-harness/browser-tabs';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { noFindings } from '@platform/storage-scenarios-harness/kept-contracts';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { TABS } from '@product/browser-device-scenarios-harness/area-troubles';
import {
  BROWSER_SIMULATION,
  BROWSER_STARTS,
  type BrowserStart,
  FIRST_START,
  openAreaBrowser,
  openFirstTabs,
  pageStarter,
  type Tamper,
  VIRTUAL_RUNTIMES,
} from '@product/browser-device-scenarios-harness/browser-start';
import {
  isSoloStep,
  SOLO_ACTIONS,
  SOLO_FAULTS,
  watchSoloFaults,
} from './actions';
import { SOLO_INVARIANTS } from './invariants';
import type { startPage } from './page-script';
import { settleSolo } from './recovery';
import { loadSolo } from './work';
import type { SoloWorld } from './world';
import { keptSpaces } from './world';

const MANY = 3;

export const soloPages = (edits?: Parameters<typeof pageStarter>[1]) =>
  pageStarter<typeof startPage>(join(import.meta.dir, 'page-script.ts'), edits);

const realPages = await soloPages();

export type SoloParts = {
  readonly id?: string;
  readonly tamper?: Tamper;
  readonly pages?: typeof realPages;
};

export function startSoloWorld(
  session: Session,
  { tamper, pages = realPages }: SoloParts,
  start: BrowserStart
): SoloWorld {
  const { browser, sharedWorkers } = openAreaBrowser(session, start);
  const world: SoloWorld = {
    session,
    browser,
    sharedWorkers,
    startPage: pages(browser, tamper),
    tabs: closedTabs(TABS),
    load: (tab) => loadSolo(world, tab),
    spaces: [],
    server: new Map(),
    network: { refusedAfterMs: null },
    findings: noFindings(),
    tally: { pages: 0, wishes: 0, moments: 0 },
  };
  openFirstTabs(world, start);
  return world;
}

function observeSolo(world: SoloWorld): Observation {
  const kept = [...keptSpaces(world).values()];
  const [first, second, third] = world.tabs.map(({ state, app }) =>
    app === null ? state : `${state}, ${String(app.calls.size > 0)}`
  );
  return {
    first,
    second,
    third,
    kept: Math.min(MANY, kept.length),
    onTheWay: kept.some(({ sharing }) => sharing === true),
    stopped: kept.some(({ stopped }) => stopped === true),
    onServer: Math.min(MANY, world.server.size),
    refuses: world.network.refusedAfterMs !== null,
    lost: world.spaces.some(({ mayBeLost }) => mayBeLost),
  };
}

export function soloTarget(parts: SoloParts = {}): ScenarioTarget {
  const system = defineSystem<SoloWorld, BrowserStart>({
    name: 'solo-spaces',
    args: FIRST_START,
    runtimes: VIRTUAL_RUNTIMES,
    create: (session, start) => startSoloWorld(session, parts, start),
    actions: SOLO_ACTIONS,
  });
  return systemTarget<SoloWorld>({
    id: parts.id ?? 'solo-spaces/two-homes',
    title: 'Spaces that only the device keeps, shared by the tabs of a browser',
    domain: 'persistence',
    sources: [
      'platform/system/browser-client',
      'platform/kv/kv-web-client',
      'platform/kv/kv-client',
      'product/spaces/spaces-client',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation: BROWSER_SIMULATION,
    system,
    accepts: isSoloStep,
    inputs: BROWSER_STARTS,
    faults: SOLO_FAULTS,
    watchFaults: watchSoloFaults,
    invariants: SOLO_INVARIANTS,
    observe: observeSolo,
    settle: settleSolo,
    elapse: { minMs: 10, maxMs: 60_000 },
    maxSteps: 14,
  });
}

export const SOLO_SPACES_TARGETS: readonly ScenarioTarget[] = [soloTarget()];
