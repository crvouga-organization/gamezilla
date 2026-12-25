import { Trans } from '@platform/lingui-solid-client/macro';
import { Status } from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/** The "Bot" badge beside a synthetic account's name, drawn from known data. */
export function AccountAutomationBadge(props: {
  readonly profileId: string;
  readonly isBot: boolean;
}): JSX.Element {
  return (
    <Show when={props.isBot}>
      <Status
        subject="participant"
        label={<Trans>Bot</Trans>}
        meaning="neutral"
        dataSet={{ testid: `account-automation-${props.profileId}` }}
      />
    </Show>
  );
}
