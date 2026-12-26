import type { Browser, BrowserContext, Page } from '@playwright/test';
import { isLayoutGoverned } from './layout-stability-tracker';

type BrowserConsoleEntry = {
  readonly kind: 'error' | 'warning' | 'pageerror';
  readonly url: string;
  readonly message: string;
};

export type BrowserConsoleTracker = {
  readonly entries: () => readonly BrowserConsoleEntry[];
  readonly problems: () => readonly string[];
};

export class BrowserConsoleError extends Error {
  override readonly name = 'BrowserConsoleError';

  constructor(problems: readonly string[]) {
    super(
      ['Browser console warnings or errors detected:', ...problems].join('\n')
    );
  }
}

type TrackerState = {
  readonly entries: BrowserConsoleEntry[];
};

function formatProblem(entry: BrowserConsoleEntry): string {
  const detail = entry.message.replace(/\s+/g, ' ').trim().slice(0, 240);
  return `  [${entry.kind}] ${entry.url}: ${detail}`;
}

function isScriptlessFrameNoise(message: string): boolean {
  return (
    message.includes("Blocked script execution in 'about:srcdoc'") &&
    message.includes('sandboxed') &&
    message.includes('allow-scripts')
  );
}

function recordEntry(state: TrackerState, entry: BrowserConsoleEntry): void {
  if (!isLayoutGoverned(entry.url)) return;
  if (isScriptlessFrameNoise(entry.message)) return;
  state.entries.push(entry);
}

function attachPage(tracker: () => TrackerState, page: Page): void {
  page.on('pageerror', (error) => {
    recordEntry(tracker(), {
      kind: 'pageerror',
      url: page.url(),
      message: error.message,
    });
  });
  page.on('console', (msg) => {
    const type = msg.type();
    if (type !== 'error' && type !== 'warning') return;
    recordEntry(tracker(), {
      kind: type,
      url: page.url(),
      message: msg.text(),
    });
  });
}

function attachContext(
  tracker: () => TrackerState,
  context: BrowserContext
): void {
  for (const page of context.pages()) attachPage(tracker, page);
  context.on('page', (page) => attachPage(tracker, page));
}

export function trackBrowserConsole(browser: Browser): {
  readonly begin: () => BrowserConsoleTracker;
} {
  let state: TrackerState = { entries: [] };
  const tracker = () => state;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    attachContext(tracker, context);
    return context;
  };
  return {
    begin: () => {
      const current: TrackerState = { entries: [] };
      state = current;
      return {
        entries: () => [...current.entries],
        problems: () => current.entries.map(formatProblem),
      };
    },
  };
}
