import { Trans } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';

import { Empty } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * `/client/events`, presentational: the client events inspector exists only
 * in the embedded product harness, so the standalone app says where to find
 * it. It takes no data.
 */
export function ClientEventsScreenView(): JSX.Element {
  return (
    <Page
      purpose="document"
      route="client-events"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Client events</Trans> },
      ]}
    >
      <Empty
        scope="page"
        title={<Trans>Not available in this app</Trans>}
        body={
          <Trans>
            Client events are available in the embedded product-harness.
          </Trans>
        }
      />
    </Page>
  );
}
