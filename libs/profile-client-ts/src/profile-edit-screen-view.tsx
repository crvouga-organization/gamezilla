import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  Alerts,
  Failure,
  Loading,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { DeviceAvatar } from './device-avatar';
import { ProfileAvatarFigure } from './profile-avatar-figure';
import type {
  ProfileIdentity,
  ProfileScreenStatus,
} from './profile-screen-view';
import { UserUsernameView } from './user-username-view';

export type ProfileEditScreenViewProps = {
  readonly identity: ProfileIdentity | null;
  readonly status: ProfileScreenStatus;
  readonly onRetry: () => void;
  readonly onOpenDetails?: (() => void) | undefined;
  readonly onOpenSocialPrivacy?: (() => void) | undefined;
  readonly onOpenPrivacy: () => void;
  readonly onOpenUsername: () => void;
  readonly onOpenAvatar: () => void;
};

function CurrentUsername(
  props: Pick<ProfileEditScreenViewProps, 'status' | 'identity'>
): JSX.Element {
  return (
    <Switch>
      <Match when={props.status === 'loading'}>
        <Loading scope="operation" />
      </Match>
      <Match when={props.status === 'ready' && props.identity}>
        {(person) => (
          <UserUsernameView
            profileId={person().profileId}
            username={person().username}
            isBot={person().isBot}
            purpose="account"
          />
        )}
      </Match>
    </Switch>
  );
}

function IdentityChoices(props: {
  readonly profile: Pick<
    ProfileEditScreenViewProps,
    'status' | 'identity' | 'onOpenUsername' | 'onOpenAvatar'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Player identity</Trans>}>
      <Entry
        behavior="open"
        title={t`Username`}
        description={t`How people find you`}
        identity={<Subject subject="profile" />}
        valueKind="pending"
        value={
          <CurrentUsername
            status={props.profile.status}
            identity={props.profile.identity}
          />
        }
        run={props.profile.onOpenUsername}
        dataSet={{ testid: Handles.profileEditUsername }}
      />
      <Entry
        behavior="open"
        title={t`Avatar`}
        description={t`Choose your look and colors`}
        identity={<Subject subject="theme" />}
        valueKind="pending"
        value={
          <Switch>
            <Match when={props.profile.status === 'loading'}>
              <Loading scope="operation" />
            </Match>
            <Match
              when={props.profile.status === 'ready' && props.profile.identity}
            >
              {(person) => (
                <ProfileAvatarFigure>
                  <DeviceAvatar
                    avatarConfig={person().avatarConfig}
                    seedFallback={person().profileId}
                    purpose="directory"
                  />
                </ProfileAvatarFigure>
              )}
            </Match>
          </Switch>
        }
        run={props.profile.onOpenAvatar}
        dataSet={{ testid: Handles.profileEditAvatar }}
      />
    </Collection>
  );
}

function SocialChoices(props: {
  readonly profile: Pick<
    ProfileEditScreenViewProps,
    'onOpenDetails' | 'onOpenSocialPrivacy'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={
        props.profile.onOpenDetails !== undefined ||
        props.profile.onOpenSocialPrivacy !== undefined
      }
    >
      <Collection scope="topic" title={<Trans>Social profile & privacy</Trans>}>
        <Show when={props.profile.onOpenDetails !== undefined}>
          <Entry
            behavior="open"
            title={t`Location & play style`}
            description={t`Where you are and how you like to play`}
            identity={<Subject subject="rules" />}
            run={() => props.profile.onOpenDetails?.()}
            dataSet={{ testid: 'profile-edit-details' }}
          />
        </Show>
        <Show when={props.profile.onOpenSocialPrivacy !== undefined}>
          <Entry
            behavior="open"
            title={t`Social privacy`}
            description={t`Who can see you and add you`}
            identity={<Subject subject="friends" />}
            run={() => props.profile.onOpenSocialPrivacy?.()}
            dataSet={{ testid: 'profile-social-privacy' }}
          />
        </Show>
      </Collection>
    </Show>
  );
}

/** The edit menu groups public identity choices separately from private account data. */
export function ProfileEditScreenView(
  props: ProfileEditScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Page
      purpose="settings"
      route="profile-edit"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans> },
      ]}
    >
      <IdentityChoices profile={props} />
      <Alerts scope="page" lifetime="condition">
        <Show when={props.status === 'failed'}>
          <Failure
            scope="section"
            title={<Trans>Your profile could not be loaded</Trans>}
            body={<Trans>Check your connection and try again.</Trans>}
            retry={{ onClick: props.onRetry }}
          />
        </Show>
      </Alerts>
      <SocialChoices profile={props} />
      <Collection scope="topic" title={<Trans>Account data</Trans>}>
        <Entry
          behavior="open"
          title={t`Account privacy`}
          description={t`Export or delete your account`}
          identity={<Subject subject="archive" />}
          run={props.onOpenPrivacy}
          dataSet={{ testid: 'profile-privacy' }}
        />
      </Collection>
    </Page>
  );
}
