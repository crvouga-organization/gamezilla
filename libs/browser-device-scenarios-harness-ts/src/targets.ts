import { join } from 'node:path';
import { noFindings } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { openBrowser } from '@pkgs/browser-model-harness-ts/browser';
import { timersOf } from '@pkgs/browser-model-harness-ts/browser-globals';
import {
  CHROMIUM,
  FIREFOX,
  LINUX_WEBKIT,
} from '@pkgs/browser-model-harness-ts/browser-kinds';
import { closedTabs } from '@pkgs/browser-model-harness-ts/browser-tabs';
import { openTab } from '@pkgs/browser-model-harness-ts/tab-moves';
import { createSharedWorkers } from '@pkgs/browser-model-harness-ts/browser-workers';
import type { BrowserGlobals } from '@pkgs/browser-model-harness-ts/scripts';
import { bundleScript } from '@pkgs/browser-model-harness-ts/scripts';
import type { Observation } from '@pkgs/deterministic-scenario-shared-ts/features';
import { systemTarget } from '@pkgs/deterministic-scenario-shared-ts/system-target';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import fc from 'fast-check';
import { DEVICE_ACTIONS, DEVICE_FAULTS, isDeviceStep } from './device-actions';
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

function startWorld(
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
      'pkgs/browser-client-ts',
      'pkgs/kv-web-client-ts',
      'pkgs/kv-root-client-ts',
      'pkgs/secure-storage-web-client-ts',
      'pkgs/secure-storage-root-shared-ts',
      'libs/app-root-shared-ts',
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
