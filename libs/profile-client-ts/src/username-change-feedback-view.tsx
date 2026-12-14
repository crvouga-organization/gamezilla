import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert, Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { useUsernameErrorText } from './username-error-label';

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

/** The profile offers a path back to the editor. The editor owns field errors. */
export function UsernameChangeFeedbackView(props: {
  readonly change: UsernameChange | null;
  readonly onChoose?: (() => void) | undefined;
}): JSX.Element {
  const errorText = useUsernameErrorText();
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
      <Match
        when={
          props.onChoose && props.change?.status === 'rejected'
            ? props.change
            : undefined
        }
      >
        {(rejected) => (
          <Failure
            scope="section"
            title={errorText(rejected())}
            body={<Trans>Your username hasn’t changed.</Trans>}
            retry={{
              label: <Trans>Choose a username</Trans>,
              onClick: () => props.onChoose?.(),
            }}
            dataSet={{
              testid: Handles.profileUsernameRefusal,
              code: rejected().code,
            }}
          />
        )}
      </Match>
    </Switch>
  );
}
