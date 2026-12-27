import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { openBrowser } from '@platform/browser-model-harness/browser';
import { timersOf } from '@platform/browser-model-harness/browser-globals';
import {
  CHROMIUM,
  FIREFOX,
  LINUX_WEBKIT,
} from '@platform/browser-model-harness/browser-kinds';
import { closedTabs } from '@platform/browser-model-harness/browser-tabs';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { BrowserGlobals } from '@platform/browser-model-harness/scripts';
import { bundleScript } from '@platform/browser-model-harness/scripts';
import { openTab } from '@platform/browser-model-harness/tab-moves';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { noFindings } from '@platform/storage-scenarios-harness/kept-contracts';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import {
  DEVICE_ACTIONS,
  DEVICE_FAULTS,
  isDeviceStep,
  watchDeviceFaults,
} from './device-actions';
import { DEVICE_INVARIANTS } from './device-invariants';
import { settleDevice } from './device-recovery';
import { loadDevice } from './device-work';
import type { DeviceWorld } from './device-world';
import { keptNotes, keptPerson, TABS } from './device-world';
import type { startPage } from './page-script';

const KINDS = {
  chromium: CHROMIUM,
  firefox: FIREFOX,
  webkit: LINUX_WEBKIT,
} as const;
const MANY = 3;

type Start = {
  readonly tabs: number;
  readonly engine: keyof typeof KINDS;
  readonly refusesStorage: boolean;
};

export type DeviceParts = {
  readonly id?: string;
  readonly tamper?: (globals: BrowserGlobals) => BrowserGlobals;
};

const script = await bundleScript(join(import.meta.dir, 'page-script.ts'));

function isPageScript(
  exported: unknown
): exported is { readonly startPage: typeof startPage } {
  return (
    typeof exported === 'object' &&
    exported !== null &&
    'startPage' in exported &&
    typeof exported.startPage === 'function'
  );
}

export function startWorld(
  session: Session,
  { tamper = (globals) => globals }: DeviceParts,
  { tabs, engine, refusesStorage }: Start
): DeviceWorld {
  const browser = openBrowser(session, {
    kind: KINDS[engine],
    programs: { worker: () => undefined, sharedWorker: () => undefined },
  });
  browser.troubles.areasAreRefused = refusesStorage;
  const world: DeviceWorld = {
    session,
    browser,
    sharedWorkers: createSharedWorkers(browser),
    startPage: ({ globals, thread }) => {
      const { exported } = script(tamper(globals));
      assert.ok(isPageScript(exported), 'the page script starts a page');
      return exported.startPage(timersOf(browser, thread));
    },
    tabs: closedTabs(TABS),
    load: (tab) => loadDevice(world, tab),
    notes: [],
    last: { person: null, since: session.ports.clock.now(), isKnown: true },
    findings: noFindings(),
    tally: { pages: 0, people: 0 },
  };
  for (let at = 0; at < tabs; at += 1) openTab(world, at);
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
  const system = defineSystem<DeviceWorld, Start>({
    name: 'browser-device',
    args: { tabs: 1, engine: 'chromium', refusesStorage: false },
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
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
    simulation:
      'The real page code behind the real browser adapters, one scope for each tab. Only the browser is simulated, with the differences that were measured in Chromium, Firefox and the WebKit of Playwright.',
    system,
    accepts: isDeviceStep,
    inputs: fc.record({
      tabs: fc.integer({ min: 0, max: TABS }),
      engine: fc.constantFrom('chromium', 'firefox', 'webkit'),
      refusesStorage: fc.oneof(
        { weight: 9, arbitrary: fc.constant(false) },
        { weight: 1, arbitrary: fc.constant(true) }
      ),
    }),
    faults: DEVICE_FAULTS,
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
