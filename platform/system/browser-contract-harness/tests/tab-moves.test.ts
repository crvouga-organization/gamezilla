import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openBrowser } from '@platform/browser-model-harness/browser';
import { FIREFOX } from '@platform/browser-model-harness/browser-kinds';
import { openPage } from '@platform/browser-model-harness/browser-page';
import type {
  LoadedPage,
  TabHost,
} from '@platform/browser-model-harness/browser-tabs';
import { closedTabs } from '@platform/browser-model-harness/browser-tabs';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import {
  freezeTab,
  leaveTab,
  openTab,
  showTab,
} from '@platform/browser-model-harness/tab-moves';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

async function openTabHost() {
  const session = await virtualTimeRuntime().open(1);
  const browser = openBrowser(session, {
    kind: FIREFOX,
    programs: { worker: () => undefined, sharedWorker: () => undefined },
  });
  const sharedWorkers = createSharedWorkers(browser);
  const tabs = closedTabs<LoadedPage>(1);
  const host: TabHost<LoadedPage> = {
    tabs,
    load: (tab) => {
      tab.app = {
        page: openPage(browser, sharedWorkers, {
          name: `page ${String(tab.at + 1)}`,
          isHidden: tab.state === 'hidden',
          tabArea: browser.newTabArea(),
          reload: () => undefined,
        }),
      };
    },
  };
  openTab(host, 0);
  const page = present(tabs[0]?.app?.page, 'opened page');
  return { session, host, page };
}

function isHidden(document: unknown): boolean {
  return (
    typeof document === 'object' &&
    document !== null &&
    Reflect.get(document, 'hidden') === true
  );
}

test('a superseded freeze on a busy tab does not freeze ahead of a later show', async () => {
  const { session, host, page } = await openTabHost();
  try {
    page.thread.keepBusy(2);
    freezeTab(host, 0);
    showTab(host, 0);
    await session.advanceTime(1);
    freezeTab(host, 0);
    await session.advanceTime(1);

    showTab(host, 0);
    await session.advanceTime(10);

    expect(page.thread.isFrozen()).toBe(false);
    expect(isHidden(page.globals.document)).toBe(false);
  } finally {
    await session.dispose();
  }
});

test('a superseded leave on a busy tab does not freeze ahead of a later return', async () => {
  const { session, host, page } = await openTabHost();
  try {
    page.thread.keepBusy(2);
    leaveTab(host, 0);
    showTab(host, 0);
    await session.advanceTime(1);
    leaveTab(host, 0);
    await session.advanceTime(1);

    showTab(host, 0);
    await session.advanceTime(10);

    expect(page.thread.isFrozen()).toBe(false);
    expect(isHidden(page.globals.document)).toBe(false);
  } finally {
    await session.dispose();
  }
});
