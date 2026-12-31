import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { ModelPage } from './browser-page';

const MOST_TABS = 10;

type TabState = 'closed' | 'shown' | 'hidden' | 'frozen' | 'left';
export type LoadedPage = { readonly page: ModelPage };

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

export function tabsIn(
  { tabs }: Pick<TabHost<LoadedPage>, 'tabs'>,
  states: readonly TabState[]
): readonly number[] {
  return tabs.flatMap(({ at, state }) => (states.includes(state) ? [at] : []));
}

export function closedTabs<App extends LoadedPage>(count: number): Tab<App>[] {
  assert.inRange(count, 0, MOST_TABS, 'a scenario has a few tabs');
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
