import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import {
  Failure,
  Loading,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { AccountPrivacyEntry } from './account-privacy-entry';
import { DeviceAvatar } from './device-avatar';
import {
  ProfileAppearanceEditor,
  type ProfileAppearanceSettings,
} from './profile-appearance-editor';
import { ProfileAvatarFigure } from './profile-avatar-figure';
import type {
  ProfileIdentity,
  ProfileScreenStatus,
} from './profile-screen-view';
import { UserUsernameView } from './user-username-view';

export type ProfileEditScreenViewProps = {
  readonly identity: ProfileIdentity | null;
  readonly status: ProfileScreenStatus;
  readonly preferences?: ProfileAppearanceSettings | undefined;
  readonly onRetry: () => Promise<unknown>;
  readonly onNavigate: (href: string) => void;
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

function CurrentAvatar(
  props: Pick<ProfileEditScreenViewProps, 'status' | 'identity'>
): JSX.Element {
  return (
    <Switch>
      <Match when={props.status === 'loading'}>
        <Loading scope="operation" />
      </Match>
      <Match when={props.status === 'ready' && props.identity}>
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
  );
}

function AppearanceChoices(props: {
  readonly profile: Pick<
    ProfileEditScreenViewProps,
    'status' | 'identity' | 'onNavigate'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>How you appear</Trans>}>
      <Entry
        behavior="visit"
        title={t`Username`}
        identity={<Subject subject="profile" />}
        valueKind="pending"
        value={
          <CurrentUsername
            status={props.profile.status}
            identity={props.profile.identity}
          />
        }
        href="/profile/handle"
        navigate={props.profile.onNavigate}
        dataSet={{ testid: Handles.profileEditUsername }}
      />
      <Entry
        behavior="visit"
        title={t`Avatar`}
        identity={<Subject subject="theme" />}
        valueKind="pending"
        value={
          <CurrentAvatar
            status={props.profile.status}
            identity={props.profile.identity}
          />
        }
        href="/profile/avatar"
        navigate={props.profile.onNavigate}
        dataSet={{ testid: Handles.profileEditAvatar }}
      />
      <Entry
        behavior="visit"
        title={t`Location & play style`}
        identity={<Subject subject="rules" />}
        href="/profile/details"
        navigate={props.profile.onNavigate}
        dataSet={{ testid: 'profile-edit-details' }}
      />
    </Collection>
  );
}

function PrivacyChoices(
  props: Pick<ProfileEditScreenViewProps, 'onNavigate'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Privacy and data</Trans>}>
      <Entry
        behavior="visit"
        title={t`Social privacy`}
        description={t`Who can see you, find you and invite you`}
        identity={<Subject subject="friends" />}
        href="/profile/social-privacy"
        navigate={props.onNavigate}
        dataSet={{ testid: 'profile-social-privacy' }}
      />
      <AccountPrivacyEntry navigate={props.onNavigate} />
    </Collection>
  );
}

/**
 * The edit menu: how the person appears (name, picture, place and play
 * style) with the current name and picture on their rows, then who may see
 * them and what happens to their data. Badge and theme are known last, so
 * they come last: nothing already shown moves when they arrive.
 */
export function ProfileEditScreenView(
  props: ProfileEditScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="profile-edit"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans> },
      ]}
    >
      <AppearanceChoices profile={props} />
      <PrivacyChoices onNavigate={props.onNavigate} />
      <Show when={props.status === 'ready' && props.identity} keyed>
        {(identity) => (
          <Show when={props.preferences}>
            {(settings) => (
              <ProfileAppearanceEditor
                identity={identity}
                settings={settings()}
              />
            )}
          </Show>
        )}
      </Show>
      <Show when={props.status === 'failed'}>
        <Failure
          read="absent"
          scope="section"
          title={<Trans>Your profile could not be loaded</Trans>}
          retry={props.onRetry}
        />
      </Show>
    </Page>
  );
}
