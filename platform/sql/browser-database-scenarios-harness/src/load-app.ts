import type { Tab } from '@platform/browser-model-harness/browser-tabs';
import { loadAgain } from '@platform/browser-model-harness/tab-moves';
import { startApp } from './app-page';
import type { Page, PageStart } from './browser-page';
import type { AppPage, World } from './browser-world';
import { oldestOnTheWay } from './calm';
import { endLoss } from './work-ledger';

export function loadApp(
  world: World,
  tab: Tab<AppPage>,
  loadPage: (how: PageStart) => Page
): void {
  const { tally, ledger } = world;
  tally.pages += 1;
  const id = tally.pages;
  const reload = (): void => {
    const isErased = world.kept().state === 'absent';
    for (const loss of app.clearing) endLoss(ledger, loss, isErased);
    loadAgain(world, tab, app);
  };
  const page = loadPage({
    name: `page ${String(id)}`,
    isHidden: tab.state === 'hidden',
    reload,
  });
  const app: AppPage = {
    id,
    page,
    calls: new Map(),
    view: {
      rows: null,
      isReading: false,
      isStale: false,
      isClosed: false,
      isLeaving: false,
      isReady: false,
    },
    announced: { heard: 0, sinceMs: oldestOnTheWay(world) },
    clearing: [],
  };
  tab.app = app;
  void startApp(world, app);
}
