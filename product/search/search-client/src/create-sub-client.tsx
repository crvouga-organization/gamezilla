import { defineSubClient, type SubClient } from '@libs/sub-client-ts/client';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { JSX } from '@solidjs/web';

function searchTabLabel(): string {
  const { t } = useLingui();
  return t`Search`;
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
