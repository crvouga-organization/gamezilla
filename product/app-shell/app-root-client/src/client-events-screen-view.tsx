import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Page, useReturn } from '@platform/ui-semantic-client/semantic-page';

import { Empty } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * `/client/events`, presentational: the client events inspector exists only
 * in the embedded product harness, so the standalone app says where to find
 * it. It takes no data.
 */
export function ClientEventsScreenView(): JSX.Element {
  const { t } = useLingui();
  const goBack = useReturn('/more');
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
        subject="information"
        title={<Trans>Client events are unavailable here</Trans>}
        body={
          <Trans>
            Open the embedded product harness to inspect client events.
          </Trans>
        }
        action={{ label: t`Go back`, onClick: goBack }}
      />
    </Page>
  );
}
