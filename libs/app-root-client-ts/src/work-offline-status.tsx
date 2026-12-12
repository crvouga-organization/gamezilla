import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Status } from '@pkgs/ui-root-client-ts/semantic-status';

import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useOfflinePreference } from './offline-preference';

/** Keep the deliberate offline choice visible from every place in the app. */
export function WorkOfflineStatus(): JSX.Element {
  const { offline } = useOfflinePreference();
  return (
    <Show when={offline()}>
      <StackHorizontal align="center">
        <Status
          subject="participant"
          label={<Trans>Working offline</Trans>}
          meaning="neutral"
          dataSet={{ testid: Handles.statusWorkOffline }}
        />
      </StackHorizontal>
    </Show>
  );
}
