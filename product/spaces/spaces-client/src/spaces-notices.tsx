import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';

/** "Spaces need a connection" — said plainly, never a silent failure. */
export function SpacesNeedConnectionNotice(): JSX.Element {
  return (
    <Alert cause="offline" dataSet={{ testid: Handles.spacesNeedConnection }}>
      <Trans>Connect to join someone else's space.</Trans>
    </Alert>
  );
}
