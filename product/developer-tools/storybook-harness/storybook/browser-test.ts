import { LayoutStabilityError } from '@platform/layout-stability-shared/layout-stability';
import { test as base, type TestInfo } from '@playwright/test';
import {
  BrowserConsoleError,
  type BrowserConsoleTracker,
  trackBrowserConsole,
} from './browser-console-tracker';
import { LAYOUT_STABILITY_ANNOTATION } from './layout-stability-annotation';
import {
  type LayoutStabilityTracker,
  trackBrowserLayout,
} from './layout-stability-tracker';

export { expect } from '@playwright/test';

type TestFixtures = {
  readonly browserConsole: BrowserConsoleTracker;
  readonly layoutStability: LayoutStabilityTracker;
};
type WorkerFixtures = {
  readonly consoleObserver: ReturnType<typeof trackBrowserConsole>;
  readonly layoutObserver: ReturnType<typeof trackBrowserLayout>;
};

async function requireCleanConsole(
  tracker: BrowserConsoleTracker,
  info: TestInfo
): Promise<void> {
  const problems = tracker.problems();
  if (problems.length === 0) return;
  await info.attach('browser-console', {
    body: JSON.stringify(tracker.entries(), null, 2),
    contentType: 'application/json',
  });
  throw new BrowserConsoleError(problems);
}

async function requireStableLayout(
  tracker: LayoutStabilityTracker,
  info: TestInfo
): Promise<void> {
  await tracker.settle();
  const problems = tracker.problems();
  info.annotations.push({
    type: LAYOUT_STABILITY_ANNOTATION,
    description: `${String(tracker.measured())} documents measured`,
  });
  if (problems.length === 0) return;
  await info.attach('layout-shifts', {
    body: JSON.stringify(tracker.violations(), null, 2),
    contentType: 'application/json',
  });
  throw new LayoutStabilityError(problems);
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  consoleObserver: [
    async ({ browser }, use) => {
      await use(trackBrowserConsole(browser));
    },
    { scope: 'worker', auto: true },
  ],
  layoutObserver: [
    async ({ browser }, use) => {
      await use(trackBrowserLayout(browser));
    },
    { scope: 'worker', auto: true },
  ],
  browserConsole: [
    async ({ consoleObserver, context }, use, info) => {
      const tracker = consoleObserver.begin();
      void context;
      await use(tracker);
      await requireCleanConsole(tracker, info);
    },
    { auto: true },
  ],
  layoutStability: [
    async ({ layoutObserver, context }, use, info) => {
      const tracker = layoutObserver.begin();
      void context;
      await use(tracker);
      await requireStableLayout(tracker, info);
    },
    { auto: true },
  ],
});
