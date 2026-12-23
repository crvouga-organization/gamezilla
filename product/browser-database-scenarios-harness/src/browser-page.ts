import type { Browser } from '@platform/browser-model-harness/browser';
import { timersOf } from '@platform/browser-model-harness/browser-globals';
import type { ModelPage } from '@platform/browser-model-harness/browser-page';
import { openPage } from '@platform/browser-model-harness/browser-page';
import type { SharedWorkers } from '@platform/browser-model-harness/browser-workers';
import type { startPage } from './page-script';
import type { ProductScripts } from './product-scripts';

export const DATABASE = 'app';

export type Page = ModelPage & { readonly app: ReturnType<typeof startPage> };

export function loadPage(
  {
    browser,
    sharedWorkers,
    scripts,
  }: {
    readonly browser: Browser;
    readonly sharedWorkers: SharedWorkers;
    readonly scripts: ProductScripts;
  },
  how: {
    readonly name: string;
    readonly isHidden: boolean;
    readonly reload: () => void;
  }
): Page {
  const page = openPage(browser, sharedWorkers, {
    ...how,
    tabArea: browser.newTabArea(),
  });
  const start = scripts.page(page.globals);
  return { ...page, app: start(DATABASE, timersOf(browser, page.thread)) };
}
