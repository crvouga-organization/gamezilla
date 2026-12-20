import type { FriendActionMutations } from '@libs/friends-shared-ts/friend-action-types';
import type {
  FriendProfile,
  FriendshipStatus,
} from '@libs/friends-shared-ts/friends-types';
import { storedText } from '@libs/moderation-shared-ts/user-written';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';

import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Empty,
  Failure,
  Loading,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { FriendActionPillsForStatus } from './friend-action-pills-by-status';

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
        <Loading scope="page" />
      </Match>
      <Match when={props.presence === 'unreachable'}>
        <Failure
          scope="page"
          cause="offline"
          title={<Trans>This profile could not be loaded</Trans>}
          body={<Trans>Check your connection and try again.</Trans>}
          retry={{ onClick: props.onRetry }}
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
  mutations: FriendActionMutations;
  addFailureCode: string | null;
  onChanged: () => void;
}): JSX.Element {
  return (
    <Section purpose="operation">
      <FriendActionPillsForStatus
        status={props.status}
        mutations={props.mutations}
        addFailureCode={() => props.addFailureCode}
        onChanged={props.onChanged}
        username={storedText(props.profile.username)}
      />
    </Section>
  );
}
