import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { SubClient } from '@product/app-module-client/client';
import { defineSubClient } from '@product/app-module-client/client';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

function BareHomeScreen(): JSX.Element {
  return (
    <Page route="harness-home" purpose="editor" trail={[{ name: 'Home' }]}>
      {null}
    </Page>
  );
}

const BARE_HOME_CLIENT = defineSubClient({
  name: 'harness-home',
  routes: [
    {
      path: '/',
      tab: true,
      component: BareHomeScreen,
    },
  ],
  tabs: [
    {
      name: 'HarnessHomeTab',
      href: '/',
      order: 0,
      label: () => 'Home',
      destination: 'home',
      testID: Handles.tabHarnessHome,
    },
  ],
});

export function withHome(clients: readonly SubClient[]): readonly SubClient[] {
  const ownsRoot = clients.some((client) =>
    client.routes.some((route) => route.path === '/')
  );
  return ownsRoot ? clients : [BARE_HOME_CLIENT, ...clients];
}
