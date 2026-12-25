import { Trans } from '@platform/lingui-solid-client/macro';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type AccountDeviceCurrentBadgeProps = {
  /** The device is the install the person is using. */
  readonly current: boolean;
};

/** "This device" badge — renders only for the current install. */
export function AccountDeviceCurrentBadge(
  props: AccountDeviceCurrentBadgeProps
): JSX.Element {
  return (
    <Show when={props.current}>
      <Status
        subject="participant"
        label={<Trans>This device</Trans>}
        meaning="info"
        dataSet={{ testid: Handles.accountDeviceCurrent }}
      />
    </Show>
  );
}
