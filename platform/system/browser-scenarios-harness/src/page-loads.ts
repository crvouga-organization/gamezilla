import type { Browser } from '@platform/browser-model-harness/browser';
import type { ModelPage } from '@platform/browser-model-harness/browser-page';
import { openPage } from '@platform/browser-model-harness/browser-page';
import type {
  LoadedPage,
  Tab,
  TabHost,
} from '@platform/browser-model-harness/browser-tabs';
import type { SharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { AreaStore } from '@platform/browser-model-harness/storage-areas';
import { loadAgain } from '@platform/browser-model-harness/tab-moves';

type AskedPage = LoadedPage & { readonly calls: Set<string> };

type PageHost<A extends LoadedPage> = TabHost<A> & {
  readonly browser: Browser;
  readonly sharedWorkers: SharedWorkers;
  readonly tally: { pages: number };
};

const tabAreas = new WeakMap<Tab<LoadedPage>, AreaStore>();

function areaOf(browser: Browser, tab: Tab<LoadedPage>): AreaStore {
  const area = tabAreas.get(tab) ?? browser.newTabArea();
  tabAreas.set(tab, area);
  return area;
}

export function loadPage<A extends LoadedPage>(
  world: PageHost<A>,
  tab: Tab<A>,
  startApp: (page: ModelPage, id: number) => A
): void {
  const { tally, browser, sharedWorkers } = world;
  tally.pages += 1;
  const id = tally.pages;
  const page = openPage(browser, sharedWorkers, {
    name: `page ${String(id)}`,
    isHidden: tab.state === 'hidden',
    tabArea: areaOf(browser, tab),
    reload: () => loadAgain(world, tab, app),
  });
  const app = startApp(page, id);
  tab.app = app;
  page.start();
}

export function ask(
  { page, calls }: AskedPage,
  what: string,
  work: () => Promise<void>,
  done: (isDone: boolean) => void
): void {
  calls.add(what);
  page.thread.later(() => {
    void work()
      .then(
        () => done(true),
        () => done(false)
      )
      .then(() => calls.delete(what));
  });
}
