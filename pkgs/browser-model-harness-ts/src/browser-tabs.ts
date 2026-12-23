import { present } from '@pkgs/assert-root-shared-ts/present';
import type { ModelPage } from './browser-page';

type TabState = 'closed' | 'shown' | 'hidden' | 'frozen' | 'left';
type LoadedPage = { readonly page: ModelPage };

export type Tab<App extends LoadedPage> = {
  readonly at: number;
  state: TabState;
  app: App | null;
};

export type TabHost<App extends LoadedPage> = {
  readonly tabs: readonly Tab<App>[];
  readonly load: (tab: Tab<App>) => void;
};

export const AWAKE: readonly TabState[] = ['shown', 'hidden'];
export const OPEN: readonly TabState[] = ['shown', 'hidden', 'frozen', 'left'];
export const AWAY: readonly TabState[] = ['hidden', 'frozen', 'left'];

export function closedTabs<App extends LoadedPage>(count: number): Tab<App>[] {
  return Array.from({ length: count }, (_, at) => ({
    at,
    state: 'closed',
    app: null,
  }));
}

export function openApps<App extends LoadedPage>({
  tabs,
}: Pick<TabHost<App>, 'tabs'>): readonly App[] {
  return tabs.flatMap(({ app }) => (app === null ? [] : [app]));
}

export function tabAt<App extends LoadedPage>(
  { tabs }: Pick<TabHost<App>, 'tabs'>,
  at: number
): Tab<App> {
  return present(tabs[at], `tab ${String(at)}`);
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
  host.load(tab);
}

export function killTab<App extends LoadedPage>(
  host: TabHost<App>,
  at: number
): void {
  const tab = tabAt(host, at);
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
  }: {
    readonly what?: 'timers' | 'everything';
    readonly hiddenMs?: number;
    readonly lastMessagesMs?: number;
  } = {}
): void {
  hideTab(host, at);
  const tab = tabAt(host, at);
  const { app } = tab;
  if (tab.state !== 'hidden' || app === null) return;
  tab.state = 'frozen';
  const { page } = app;
  const freeze = (): void => {
    if (tab.state === 'frozen' && tab.app === app)
      page.freeze(what, lastMessagesMs);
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
  app.page.thread.later(() => {
    if (tab.state !== 'left' || tab.app !== app) return;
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
  if (app === null) host.load(tab);
  else if (state === 'left') void app.page.comeBack();
  else app.page.thaw(false);
}
