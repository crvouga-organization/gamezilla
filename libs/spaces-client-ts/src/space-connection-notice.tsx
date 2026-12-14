import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

export function SpaceHostOfflineNotice(): JSX.Element {
  return (
    <Alert
      severity="info"
      cause="offline"
      dataSet={{ testid: Handles.spaceHostOffline }}
    >
      <Trans>
        The host is offline. This space will reconnect when they return.
      </Trans>
    </Alert>
  );
}
