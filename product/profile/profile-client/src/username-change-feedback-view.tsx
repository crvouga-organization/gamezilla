import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export type UsernameChange =
  | { readonly status: 'confirmed' }
  | { readonly status: 'pending'; readonly online: boolean }
  | { readonly status: 'rejected'; readonly code: string };

type PendingUsernameChange = Extract<UsernameChange, { status: 'pending' }>;

function PendingUsernameNotice(props: {
  readonly change: PendingUsernameChange;
}): JSX.Element {
  return (
    <Alert
      severity="neutral"
      dataSet={{ testid: Handles.profileUsernamePending }}
    >
      <Switch
        fallback={
          <Trans>
            Your username change will be shared when the connection returns.
          </Trans>
        }
      >
        <Match when={props.change.online}>
          <Trans>Sharing your username change…</Trans>
        </Match>
      </Switch>
    </Alert>
  );
}

/** Shows pending and confirmed username sync outcomes. The username form owns refusal errors. */
export function UsernameChangeFeedbackView(props: {
  readonly change: UsernameChange | null;
}): JSX.Element {
  return (
    <Switch>
      <Match
        when={props.change?.status === 'pending' ? props.change : undefined}
      >
        {(pending) => <PendingUsernameNotice change={pending()} />}
      </Match>
      <Match when={props.change?.status === 'confirmed'}>
        <Alert
          severity="success"
          dataSet={{ testid: Handles.profileUsernameSaved }}
        >
          <Trans>Saved</Trans>
        </Alert>
      </Match>
    </Switch>
  );
}
