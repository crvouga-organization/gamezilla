import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { useFriendRequestErrorText } from './friend-request-error-label';

export type FriendRequestOutcome =
  | { readonly status: 'confirmed' }
  | { readonly status: 'pending'; readonly online: boolean }
  | { readonly status: 'rejected'; readonly code: string };

export type FriendRequestDelivery = FriendRequestOutcome['status'] | undefined;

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
