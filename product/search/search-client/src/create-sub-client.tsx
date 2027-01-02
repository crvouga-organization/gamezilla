import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  defineSubClient,
  type SubClient,
} from '@product/app-module-client/client';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';

function searchTabLabel(): string {
  const { t } = useLingui();
  return t`Explore`;
}

type DeferredRoute = (() => JSX.Element) & {
  readonly preload: () => Promise<unknown>;
};

export function createSearchClient(SearchRoute: DeferredRoute): SubClient {
  return defineSubClient({
    name: 'search',
    prefetch: SearchRoute.preload,
    routes: [{ path: '/search', tab: true, component: SearchRoute }],
    tabs: [
      {
        name: 'Search',
        href: '/search',
        order: 1,
        label: searchTabLabel,
        destination: 'search',
        testID: Handles.tabSearch,
      },
    ],
  });
}
