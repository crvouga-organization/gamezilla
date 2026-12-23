import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';

export function SpaceHostOfflineNotice(): JSX.Element {
  return (
    <Alert cause="offline" dataSet={{ testid: Handles.spaceHostOffline }}>
      <Trans>
        The host is offline. This space will reconnect when they return.
      </Trans>
    </Alert>
  );
}
