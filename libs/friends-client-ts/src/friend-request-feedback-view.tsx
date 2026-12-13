import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert, Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { useFriendRequestErrorText } from './friend-request-error-label';

export type FriendRequestOutcome =
  | { readonly status: 'pending'; readonly online: boolean }
  | { readonly status: 'rejected'; readonly code: string };

/** Presentational: the outcome of a friend request beside the profile. */
export function FriendRequestFeedbackView(props: {
  readonly outcome: FriendRequestOutcome | null;
}): JSX.Element {
  const errorText = useFriendRequestErrorText();
  return (
    <Switch>
      <Match
        when={props.outcome?.status === 'pending' ? props.outcome : undefined}
      >
        {(pending) => (
          <Alert
            severity="neutral"
            dataSet={{ testid: Handles.friendRequestPending }}
          >
            <Switch
              fallback={
                <Trans>
                  Your friend request will be shared when the connection
                  returns.
                </Trans>
              }
            >
              <Match when={pending().online}>
                <Trans>Sharing your friend request…</Trans>
              </Match>
            </Switch>
          </Alert>
        )}
      </Match>
      <Match
        when={props.outcome?.status === 'rejected' ? props.outcome : undefined}
      >
        {(rejected) => (
          <Alerts scope="page" lifetime="event">
            <Alert
              severity="error"
              dataSet={{ testid: Handles.friendRequestRefusal }}
            >
              <Trans>Friend request not sent.</Trans>{' '}
              {errorText(rejected().code)}
            </Alert>
          </Alerts>
        )}
      </Match>
    </Switch>
  );
}
