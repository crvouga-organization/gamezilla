import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Empty,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import type {
  FriendProfile,
  FriendshipStatus,
} from '@product/friends-shared/friends-types';
import { storedText } from '@product/moderation-shared/user-written';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { FriendActionPillsForStatus } from './friend-action-pills-by-status';
import type { FriendRequestDelivery } from './friend-request-feedback-view';

export type FriendUserPresence =
  | 'loading'
  | 'unreachable'
  | 'unavailable'
  | 'deleted'
  | 'shown';

/** The whole screen while there is no person to show, and why. */
export function FriendUserPlaceholder(props: {
  readonly presence: Exclude<FriendUserPresence, 'shown'>;
  readonly onRetry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  return (
    <Switch>
      <Match when={props.presence === 'loading'}>
        <Loading scope="page" caption={<Trans>Loading profile…</Trans>} />
      </Match>
      <Match when={props.presence === 'unreachable'}>
        <Failure
          read="absent"
          scope="page"
          title={<Trans>This profile could not be loaded</Trans>}
          retry={props.onRetry}
          dataSet={{ testid: 'friend-profile-load-error' }}
        />
      </Match>
      <Match
        when={props.presence === 'unavailable' || props.presence === 'deleted'}
      >
        <Empty
          scope="page"
          subject="profile"
          title={
            props.presence === 'deleted' ? (
              <Trans>Account deleted</Trans>
            ) : (
              <Trans>Profile unavailable</Trans>
            )
          }
          body={
            props.presence === 'deleted' ? (
              <Trans>This account was deleted.</Trans>
            ) : (
              <Trans>
                This profile doesn't exist or is no longer available.
              </Trans>
            )
          }
          action={{
            label: t`Back to friends`,
            onClick: () => router.push({ pathname: '/profile/friends' }),
          }}
          dataSet={{ testid: 'friend-profile-unavailable' }}
        />
      </Match>
    </Switch>
  );
}

/** Add / accept / cancel / unblock, spanning the identity column. */
export function FriendUserIdentityActions(props: {
  profile: FriendProfile;
  status: FriendshipStatus;
  delivery?: FriendRequestDelivery;
  mutations: FriendActionMutations;
  addFailureCode: string | null;
  onChanged: () => void;
}): JSX.Element {
  return (
    <Section purpose="operation">
      <FriendActionPillsForStatus
        status={props.status}
        delivery={props.delivery}
        mutations={props.mutations}
        addFailureCode={() => props.addFailureCode}
        onChanged={props.onChanged}
        username={storedText(props.profile.username)}
      />
    </Section>
  );
}
