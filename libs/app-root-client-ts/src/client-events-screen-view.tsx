import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { ContentScreen } from '@pkgs/ui-root-client-ts/content-screen';
import { Empty } from '@pkgs/ui-root-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * `/client/events`, presentational: the client events inspector exists only
 * in the embedded product harness, so the standalone app says where to find
 * it. It takes no data.
 */
export function ClientEventsScreenView(): JSX.Element {
  return (
    <ContentScreen
      screenId="client-events"
      breadcrumbs={[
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
    </ContentScreen>
  );
}
