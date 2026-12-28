import { Trans } from '@platform/lingui-solid-client/macro';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useOfflinePreference } from './offline-preference';

/** Keep the deliberate offline choice visible from every place in the app. */
export function WorkOfflineStatus(): JSX.Element {
  const { offline } = useOfflinePreference();
  return (
    <Show when={offline()}>
      <Section purpose="indicator">
        <Status
          subject="participant"
          label={<Trans>Sync paused</Trans>}
          meaning="neutral"
          dataSet={{ testid: Handles.statusWorkOffline }}
        />
      </Section>
    </Show>
  );
}
