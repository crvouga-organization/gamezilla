import type { LoadedPage, Tab, TabHost } from './browser-tabs';
import { tabAt } from './browser-tabs';

const moves = new WeakMap<Tab<LoadedPage>, number>();

function nextMove(tab: Tab<LoadedPage>): number {
  const next = (moves.get(tab) ?? 0) + 1;
  moves.set(tab, next);
  return next;
}

function isSameMove(
  tab: Tab<LoadedPage>,
  app: LoadedPage,
  move: number
): boolean {
  return tab.app === app && moves.get(tab) === move;
}

function leavePage({ page }: LoadedPage): void {
  page.leave({ toReturn: false });
}

export function openTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  if (tab.state !== 'closed') return;
  tab.state = 'shown';
  nextMove(tab);
  host.load(tab);
}

export function killTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  nextMove(tab);
  tab.app?.page.thread.end();
  tab.app = null;
  tab.state = 'closed';
}

export function closeTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  const { app } = tab;
  if (tab.state === 'frozen' || tab.state === 'left') {
    killTab(host, at);
    return;
  }
  if (app === null) return;
  nextMove(tab);
  app.page.thread.later(() => leavePage(app));
  tab.app = null;
  tab.state = 'closed';
}

export function loadAgain<App extends LoadedPage>(
  host: TabHost<App>,
  tab: Tab<App>,
  app: App
): void {
  app.page.thread.later(() => {
    if (tab.app !== app) return;
    nextMove(tab);
    leavePage(app);
    if (tab.state === 'frozen') tab.state = 'hidden';
    if (tab.state === 'left') tab.state = 'shown';
    host.load(tab);
  });
}

export function reloadTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  if (tab.app !== null) loadAgain(host, tab, tab.app);
}

export function hideTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  if (tab.state !== 'shown') return;
  tab.state = 'hidden';
  nextMove(tab);
  const { app } = tab;
  app?.page.thread.later(() => app.page.setHidden(true));
}

export function freezeTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number,
  {
    what = 'everything',
    hiddenMs = 0,
    lastMessagesMs = 0,
    onFrozen,
  }: {
    readonly what?: 'timers' | 'everything';
    readonly hiddenMs?: number;
    readonly lastMessagesMs?: number;
    readonly onFrozen?: () => void;
  } = {}
): void {
  hideTab(host, at);
  const tab = tabAt(host, at);
  const { app } = tab;
  if (tab.state !== 'hidden' || app === null) return;
  tab.state = 'frozen';
  const move = nextMove(tab);
  const { page } = app;
  const freeze = (): void => {
    if (isSameMove(tab, app, move)) page.freeze(what, lastMessagesMs, onFrozen);
  };
  if (hiddenMs === 0) page.thread.later(freeze);
  else page.thread.later(() => page.thread.later(freeze, hiddenMs));
}

export function leaveTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  const { app } = tab;
  if (tab.state !== 'shown' || app === null) return;
  tab.state = 'left';
  const move = nextMove(tab);
  app.page.thread.later(() => {
    if (!isSameMove(tab, app, move)) return;
    app.page.thread.onEnd(() => {
      if (tab.app === app) tab.app = null;
    });
    app.page.leave({ toReturn: true });
  });
}

export function showTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
  const { app, state } = tab;
  if (state === 'shown' || state === 'closed') return;
  tab.state = 'shown';
  nextMove(tab);
  if (app === null) host.load(tab);
  else if (state === 'left') void app.page.comeBack();
  else app.page.thaw(false);
}
