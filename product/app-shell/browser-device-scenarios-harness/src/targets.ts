import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { timersOf } from '@platform/browser-model-harness/browser-globals';
import { closedTabs } from '@platform/browser-model-harness/browser-tabs';
import {
  AREA_FAULTS,
  TABS,
} from '@platform/browser-scenarios-harness/area-troubles';
import {
  BROWSER_SIMULATION,
  BROWSER_STARTS,
  type BrowserStart,
  FIRST_START,
  openAreaBrowser,
  openFirstTabs,
  pageScript,
  startsPages,
  type Tamper,
  VIRTUAL_RUNTIMES,
} from '@platform/browser-scenarios-harness/browser-start';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { noFindings } from '@platform/storage-scenarios-harness/kept-contracts';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import {
  DEVICE_ACTIONS,
  isDeviceStep,
  watchDeviceFaults,
} from './device-actions';
import { DEVICE_INVARIANTS } from './device-invariants';
import { settleDevice } from './device-recovery';
import { loadDevice } from './device-work';
import type { DeviceWorld } from './device-world';
import { keptNotes, keptPerson } from './device-world';
import type { startPage } from './page-script';

const MANY = 3;

export type DeviceParts = {
  readonly id?: string;
  readonly tamper?: Tamper;
};

const script = await pageScript(join(import.meta.dir, 'page-script.ts'));

function isPageScript(
  exported: unknown
): exported is { readonly startPage: typeof startPage } {
  return startsPages(exported);
}

export function startWorld(
  session: Session,
  { tamper }: DeviceParts,
  start: BrowserStart
): DeviceWorld {
  const { browser, sharedWorkers } = openAreaBrowser(session, start);
  const world: DeviceWorld = {
    session,
    browser,
    sharedWorkers,
    startPage: (page) => {
      const exported = script(page, tamper);
      assert.ok(isPageScript(exported), 'the page script starts a page');
      return exported.startPage(timersOf(browser, page.thread));
    },
    tabs: closedTabs(TABS),
    load: (tab) => loadDevice(world, tab),
    notes: [],
    last: { person: null, since: session.ports.clock.now(), isKnown: true },
    findings: noFindings(),
    tally: { pages: 0, people: 0 },
  };
  openFirstTabs(world, start);
  return world;
}

function observeWorld(world: DeviceWorld): Observation {
  const [first, second, third] = world.tabs.map(({ state, app }) =>
    app === null
      ? state
      : `${state}, ${app.device.uploads() ? 'uploads' : 'waits'}, ${String(app.calls.size > 0)}`
  );
  return {
    first,
    second,
    third,
    notes: Math.min(MANY, keptNotes(world).length),
    isSomebody: keptPerson(world) !== null,
    lost: world.notes.some(({ mayBeLost }) => mayBeLost),
  };
}

export function deviceTarget(parts: DeviceParts = {}): ScenarioTarget {
  const system = defineSystem<DeviceWorld, BrowserStart>({
    name: 'browser-device',
    args: FIRST_START,
    runtimes: VIRTUAL_RUNTIMES,
    create: (session, start) => startWorld(session, parts, start),
    actions: DEVICE_ACTIONS,
  });
  return systemTarget<DeviceWorld>({
    id: parts.id ?? 'browser-device/kept-values',
    title: 'Choices, sign-in and upload duty shared by the tabs of a browser',
    domain: 'persistence',
    sources: [
      'platform/system/browser-client',
      'platform/kv/kv-web-client',
      'platform/kv/kv-client',
      'platform/secrets/secure-storage-web-client',
      'platform/secrets/secure-storage-shared',
      'product/app-shell/app-root-shared',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation: BROWSER_SIMULATION,
    system,
    accepts: isDeviceStep,
    inputs: BROWSER_STARTS,
    faults: AREA_FAULTS,
    watchFaults: watchDeviceFaults,
    invariants: DEVICE_INVARIANTS,
    observe: observeWorld,
    settle: settleDevice,
    elapse: { minMs: 10, maxMs: 60_000 },
    maxSteps: 14,
  });
}

export const BROWSER_DEVICE_TARGETS: readonly ScenarioTarget[] = [
  deviceTarget(),
];
