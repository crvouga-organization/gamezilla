import { join } from 'node:path';
import { assert } from '@platform/assert-shared/singleton';
import type { Browser } from '@platform/browser-model-harness/browser';
import { openBrowser } from '@platform/browser-model-harness/browser';
import { timersOf } from '@platform/browser-model-harness/browser-globals';
import {
  CHROMIUM,
  FIREFOX,
  LINUX_WEBKIT,
} from '@platform/browser-model-harness/browser-kinds';
import type { ModelPage } from '@platform/browser-model-harness/browser-page';
import type {
  LoadedPage,
  TabHost,
} from '@platform/browser-model-harness/browser-tabs';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { Edit } from '@platform/browser-model-harness/edited-source';
import { edited } from '@platform/browser-model-harness/edited-source';
import type { BrowserGlobals } from '@platform/browser-model-harness/scripts';
import { bundleScript } from '@platform/browser-model-harness/scripts';
import { openTab } from '@platform/browser-model-harness/tab-moves';
import type { Timers } from '@platform/clock-shared/types';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import { TABS } from './area-troubles';

const KINDS = {
  chromium: CHROMIUM,
  firefox: FIREFOX,
  webkit: LINUX_WEBKIT,
} as const;

export type BrowserStart = {
  readonly tabs: number;
  readonly engine: keyof typeof KINDS;
  readonly refusesStorage: boolean;
};

export type Tamper = (globals: BrowserGlobals) => BrowserGlobals;

export const FIRST_START: BrowserStart = {
  tabs: 1,
  engine: 'chromium',
  refusesStorage: false,
};

export const BROWSER_STARTS = fc.record({
  tabs: fc.integer({ min: 0, max: TABS }),
  engine: fc.constantFrom('chromium', 'firefox', 'webkit'),
  refusesStorage: fc.oneof(
    { weight: 9, arbitrary: fc.constant(false) },
    { weight: 1, arbitrary: fc.constant(true) }
  ),
});

export const BROWSER_SIMULATION =
  'The real page code behind the real browser adapters, one scope for each tab. Only the browser is simulated, with the differences that were measured in Chromium, Firefox and the WebKit of Playwright.';

export const VIRTUAL_RUNTIMES = [
  defineRuntime({
    default: true,
    name: 'virtual',
    create: () => virtualTimeRuntime(),
  }),
];

export function openAreaBrowser(
  session: Session,
  { engine, refusesStorage }: BrowserStart
) {
  const browser = openBrowser(session, {
    kind: KINDS[engine],
    programs: { worker: () => undefined, sharedWorker: () => undefined },
  });
  browser.troubles.areasAreRefused = refusesStorage;
  return { browser, sharedWorkers: createSharedWorkers(browser) };
}

export function openFirstTabs<A extends LoadedPage>(
  world: TabHost<A>,
  { tabs }: BrowserStart
): void {
  for (let at = 0; at < tabs; at += 1) openTab(world, at);
}

function isPageScript<Start>(
  exported: unknown
): exported is { readonly startPage: Start } {
  return (
    typeof exported === 'object' &&
    exported !== null &&
    'startPage' in exported &&
    typeof exported.startPage === 'function'
  );
}

/** Runs a page script of this package in a scope of its own for each page. */
export async function pageStarter<Start extends (timers: Timers) => object>(
  file: string,
  edits: readonly Edit[] = []
) {
  const script = await bundleScript(join(import.meta.dir, file), {
    plugins: edits.map(edited),
  });
  return (browser: Browser, tamper: Tamper = (globals) => globals) =>
    ({ globals, thread }: ModelPage): ReturnType<Start> => {
      const { exported } = script(tamper(globals));
      assert.ok(
        isPageScript<(timers: Timers) => ReturnType<Start>>(exported),
        'the page script starts a page'
      );
      return exported.startPage(timersOf(browser, thread));
    };
}
