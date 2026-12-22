import { present } from '@pkgs/assert-root-shared-ts/present';
import { startApp } from './app-page';
import { loadPage } from './browser-page';
import type { AppPage, Tab, World } from './browser-world';
import { endLoss } from './work-ledger';

export function tabAt({ tabs }: World, at: number): Tab {
  return present(tabs[at], `tab ${String(at)}`);
}

function leavePage({ page }: AppPage): void {
  page.tellWindow('pagehide', { persisted: false });
  page.thread.end();
}

export function loadApp(world: World, tab: Tab): void {
  const { browser, sharedWorkers, tally, ledger } = world;
  tally.pages += 1;
  const id = tally.pages;
  const reload = (): void => {
    const isErased = world.kept().state === 'absent';
    for (const loss of app.clearing) endLoss(ledger, loss, isErased);
    page.thread.later(() => {
      if (tab.app !== app) return;
      leavePage(app);
      world.load(tab);
    });
  };
  const page = loadPage(browser, sharedWorkers, {
    name: `page ${String(id)}`,
    isHidden: tab.state === 'hidden',
    reload,
  });
  const app: AppPage = {
    id,
    page,
    calls: new Map(),
    view: { rows: null, isReading: false, isStale: false, isClosed: false },
    announced: { heard: 0, since: ledger.turn },
    clearing: [],
  };
  tab.app = app;
  void startApp(world, app);
}

export function openTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  if (tab.state !== 'closed') return;
  tab.state = 'shown';
  loadApp(world, tab);
}

export function killTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  tab.app?.page.thread.end();
  tab.app = null;
  tab.state = 'closed';
}

export function closeTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  const { app } = tab;
  if (app === null) return;
  if (tab.state === 'frozen' || tab.state === 'left') {
    killTab(world, at);
    return;
  }
  app.page.thread.later(() => leavePage(app));
  tab.app = null;
  tab.state = 'closed';
}

export function reloadTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  const { app } = tab;
  if (app === null) return;
  app.page.thread.later(() => {
    if (tab.app !== app) return;
    leavePage(app);
    loadApp(world, tab);
  });
}

export function hideTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  if (tab.state !== 'shown') return;
  tab.state = 'hidden';
  const { app } = tab;
  app?.page.thread.later(() => app.page.setHidden(true));
}

export function freezeTab(world: World, at: number): void {
  hideTab(world, at);
  const tab = tabAt(world, at);
  const { app } = tab;
  if (tab.state !== 'hidden' || app === null) return;
  tab.state = 'frozen';
  app.page.thread.later(() => {
    if (tab.state !== 'frozen' || tab.app !== app) return;
    if (world.browser.kind.announcesFreezing) app.page.tellDocument('freeze');
    app.page.thread.freeze();
  });
}

export function leaveTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  const { app } = tab;
  if (tab.state !== 'shown' || app === null) return;
  tab.state = 'left';
  app.page.thread.later(() => {
    if (tab.state !== 'left' || tab.app !== app) return;
    app.page.tellWindow('pagehide', { persisted: true });
    app.page.setHidden(true);
    app.page.thread.freeze();
  });
}

export function showTab(world: World, at: number): void {
  const tab = tabAt(world, at);
  const { app, state } = tab;
  if (app === null || state === 'shown') return;
  const { page } = app;
  tab.state = 'shown';
  page.thread.thaw(() => {
    if (state === 'frozen' && world.browser.kind.announcesFreezing)
      page.tellDocument('resume');
    if (state === 'left') page.tellWindow('pageshow', { persisted: true });
    page.setHidden(false);
  });
}
