import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import { PHONE_INVARIANTS } from '@platform/browser-database-scenarios-harness/browser-invariants';
import { DATABASE } from '@platform/browser-database-scenarios-harness/browser-page';
import { settleBrowser } from '@platform/browser-database-scenarios-harness/browser-recovery';
import { emptyBooks } from '@platform/browser-database-scenarios-harness/browser-world';
import { loadApp } from '@platform/browser-database-scenarios-harness/load-app';
import { openBrowser } from '@platform/browser-model-harness/browser';
import { LINUX_WEBKIT } from '@platform/browser-model-harness/browser-kinds';
import { openPage } from '@platform/browser-model-harness/browser-page';
import { closedTabs } from '@platform/browser-model-harness/browser-tabs';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { BrowserGlobals } from '@platform/browser-model-harness/scripts';
import { bundleScript } from '@platform/browser-model-harness/scripts';
import { openTab } from '@platform/browser-model-harness/tab-moves';
import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { BunPlugin } from 'bun';
import fc from 'fast-check';
import type { NativeHabits } from './native-app';
import { startNativeApp } from './native-app';
import type { PhoneWorld } from './phone-actions';
import {
  isPhoneStep,
  PHONE_ACTIONS,
  PHONE_FAULTS,
  watchPhoneFaults,
} from './phone-actions';
import type { startPage } from './phone-page-script';

const PAGES = 1;
const CALLS_MS = [0, 0, 4, 40];
const FEW = ['no', 'one', 'two', 'many'];

type PhoneScript = (globals: BrowserGlobals) => typeof startPage;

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

export async function bundlePhoneScript(
  plugins: readonly BunPlugin[] = []
): Promise<PhoneScript> {
  const script = await bundleScript(
    join(import.meta.dir, 'phone-page-script.ts'),
    { plugins }
  );
  return (globals) => {
    const { exported } = script(globals);
    assert.ok(isPageScript(exported), 'the phone script starts a page');
    return exported.startPage;
  };
}

type PhoneParts = {
  readonly id?: string;
  readonly without?: string;
  readonly script: PhoneScript;
  readonly habits?: NativeHabits;
};

type PhoneStart = { readonly callMs?: number };

function startPhone(
  session: Session,
  { script, habits }: PhoneParts,
  { callMs = 0 }: PhoneStart
): PhoneWorld {
  const browser = openBrowser(session, {
    kind: LINUX_WEBKIT,
    programs: { worker: () => undefined, sharedWorker: () => undefined },
  });
  const sharedWorkers = createSharedWorkers(browser);
  const { host, troubles } = browser;
  const native = startNativeApp(host, troubles.recorder, { ...habits, callMs });
  const world: PhoneWorld = {
    session,
    browser,
    sharedWorkers,
    native,
    tabs: closedTabs(PAGES),
    kept: native.kept,
    load: (tab) =>
      loadApp(world, tab, (how) => {
        const tabArea = browser.newTabArea();
        const page = openPage(browser, sharedWorkers, { ...how, tabArea });
        const start = script(page.globals);
        const plugin = native.pluginFor(page.thread);
        return { ...page, app: start(DATABASE, plugin, how.reload) };
      }),
    ...emptyBooks(),
  };
  openTab(world, 0);
  return world;
}

const few = (count: number): string => FEW[Math.min(count, 3)] ?? 'many';

function observePhone(world: PhoneWorld): Observation {
  const { tabs, ledger, kept, native } = world;
  return {
    page: `${few(tabs[0]?.app?.calls.size ?? 0)} waiting`,
    transaction: native.isInTransaction() ? 'open' : 'none',
    file: `${kept().state} with ${few(kept().rows.length)} rows`,
    losses: few(ledger.losses.length),
    storage: native.troubles.isFull() ? 'full' : 'has room',
  };
}

export function phoneTarget(parts: PhoneParts): ScenarioTarget {
  const system = defineSystem<PhoneWorld, PhoneStart>({
    name: 'phone-database',
    args: {},
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
    create: (session, start) => startPhone(session, parts, start),
    actions: PHONE_ACTIONS,
  });
  return systemTarget<PhoneWorld>({
    id: parts.id ?? 'phone-database/app',
    title: 'The local database of the phone app',
    domain: 'persistence',
    sources: [
      'platform/device/device-capacitor-client',
      'platform/sql/sql-client-sqlite-shared',
      'apps/client/ios/App/App/native-sqlite-plugin.swift',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'The real script of the page over a real SQLite. The app around the page is simulated: its queue, the bridge between both, and the rules of native-sqlite-plugin.swift.',
    system,
    accepts: isPhoneStep,
    inputs: fc.record({ callMs: fc.constantFrom(...CALLS_MS) }),
    faults: PHONE_FAULTS,
    watchFaults: watchPhoneFaults,
    invariants: PHONE_INVARIANTS.filter(({ id }) => id !== parts.without),
    observe: observePhone,
    settle: settleBrowser,
    elapse: { minMs: 10, maxMs: 60_000 },
    maxSteps: 14,
  });
}
