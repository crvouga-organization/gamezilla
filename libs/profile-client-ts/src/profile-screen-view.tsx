import type { UserWritten } from '@libs/moderation-shared-ts/user-written';
import type { AvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import type { UserProfileViewResult } from '@libs/profile-shared-ts/social-result-queries';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';

import { Action, Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  EditPortrait,
  Profile,
} from '@pkgs/ui-semantic-client-ts/semantic-profile';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Alert,
  Alerts,
  Failure,
  Loading,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { DeviceAvatar } from './device-avatar';
import { ProfileAvatarFigure } from './profile-avatar-figure';
import { ProfileBioMetaView } from './profile-bio-meta-view';
import type { ProfileTabKey } from './social-profile-tabs-view';
import { UserUsernameView } from './user-username-view';
import {
  type UsernameChange,
  UsernameChangeFeedbackView,
} from './username-change-feedback-view';

export type ProfileScreenStatus = 'loading' | 'failed' | 'ready';

export type ProfileIdentity = {
  readonly profileId: string;
  readonly username: UserWritten<'username'> | null;
  readonly avatarConfig: AvatarConfig | null;
  readonly isBot: boolean;
  readonly joinedAt: string | null;
};

export type ProfileScreenViewProps = {
  readonly status: ProfileScreenStatus;
  /** Null until the session has an id; the avatar then shows a silhouette. */
  readonly identity: ProfileIdentity | null;
  /** The alias others see while the username is no longer allowed. */
  readonly standInName: string | null;
  /** The last username change, while it is shared or after it was refused. */
  readonly usernameChange: UsernameChange | null;
  /** Inline notice for a refused avatar change, under the identity. */
  readonly notice?: JSX.Element;
  /** The friends panel's row to the friends list (signed-in; guests open sign-in on tap). */
  readonly friendsStats?: JSX.Element | undefined;
  /** How many friends, as the number the identity's Friends fact shows. */
  readonly friendsCount?: JSX.Element | undefined;
  /** The friends panel's action rows, under the count (Find friends). */
  readonly friendsActions?: JSX.Element | undefined;
  /**
   * The rooms friends are in right now, each with Join: the page's main
   * section, drawn by the friends sub (nothing while nobody is playing).
   */
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly matchActivity?: JSX.Element;
  readonly leaderboard?: JSX.Element;
  readonly profileView?: UserProfileViewResult | null | undefined;
  readonly tabsContent?: JSX.Element | undefined;
  readonly onSelectTab?: ((tab: ProfileTabKey) => void) | undefined;
  readonly onOpenFriends?: (() => void) | undefined;
  readonly onOpenPrivacy?: (() => void) | undefined;
  readonly onShareProfile?: (() => void) | undefined;
  readonly onChangeAvatar: () => void;
  readonly onEditProfile: () => void;
  /** Opens Settings (sound, account and the rest). */
  readonly onOpenSettings: () => void;
  readonly onChooseUsername: () => void;
  readonly onRetry: () => void;
};

function ProfileName(
  props: Pick<ProfileScreenViewProps, 'status' | 'identity'>
): JSX.Element {
  return (
    <Section purpose="resultNotice">
      <Show
        when={props.status !== 'loading'}
        fallback={<Loading scope="identity" />}
      >
        <Show when={props.identity}>
          {(identity) => (
            <UserUsernameView
              profileId={identity().profileId}
              username={identity().username}
              isBot={identity().isBot}
              testId={Handles.profileDisplayUsername}
              purpose="profile"
            />
          )}
        </Show>
      </Show>
    </Section>
  );
}

function ProfileNotices(
  props: Pick<
    ProfileScreenViewProps,
    | 'status'
    | 'standInName'
    | 'usernameChange'
    | 'notice'
    | 'onRetry'
    | 'onChooseUsername'
  >
): JSX.Element {
  return (
    <>
      <Show when={props.status === 'failed'}>
        <Failure
          scope="section"
          title={<Trans>Your profile could not be loaded</Trans>}
          body={<Trans>Check your connection and try again.</Trans>}
          retry={{ onClick: () => props.onRetry() }}
          dataSet={{ testid: 'profile-load-error' }}
        />
      </Show>
      <Alerts scope="page" lifetime="event">
        <Show when={props.standInName}>
          {(alias) => <StandInNoticeView alias={alias()} />}
        </Show>
      </Alerts>
      {props.notice}
      <UsernameChangeFeedbackView
        change={props.usernameChange}
        onChoose={() => props.onChooseUsername()}
      />
    </>
  );
}

function StandInNoticeView(props: { readonly alias: string }): JSX.Element {
  const { t } = useLingui();
  const notice = (alias: string) =>
    t`Other people see you as ${alias} until you choose a new username`;
  return (
    <Alert
      severity="neutral"
      dataSet={{ testid: Handles.profileStandInNotice }}
    >
      {notice(props.alias)}
    </Alert>
  );
}

function useJoinedLabel(joinedAt: () => string | null): () => string | null {
  const { i18n } = useLingui();
  return () => {
    const at = joinedAt();
    if (at === null) return null;
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return null;
    return dateTimeFormat(i18n().locale, {
      month: 'long',
      year: 'numeric',
    }).format(date);
  };
}

function ProfileFriendsFact(props: {
  readonly count: JSX.Element;
  readonly onOpenFriends: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const fact = () => (
    <Section purpose="attribute">
      <Narrative purpose="annotation">
        <Trans>Friends</Trans>
      </Narrative>
      {props.count}
    </Section>
  );
  return (
    <Show when={props.onOpenFriends} fallback={fact()}>
      {(open) => (
        <Activate
          intent="browse-friends"
          run={open()}
          name={t`All friends`}
          testId={Handles.profileFriendsStats}
        >
          {fact()}
        </Activate>
      )}
    </Show>
  );
}

function ProfileFacts(props: {
  readonly friendsCount: JSX.Element | undefined;
  readonly onOpenFriends: (() => void) | undefined;
  readonly joinedAt: string | null;
}): JSX.Element {
  const joined = useJoinedLabel(() => props.joinedAt);
  return (
    <Show when={props.friendsCount !== undefined || joined() !== null}>
      <Section purpose="biography" testId={Handles.profileFacts}>
        <Show when={props.friendsCount !== undefined}>
          <ProfileFriendsFact
            count={props.friendsCount}
            onOpenFriends={props.onOpenFriends}
          />
        </Show>
        <Show when={joined()}>
          {(month) => (
            <Narrative purpose="metadata">
              <Trans>Joined {month()}</Trans>
            </Narrative>
          )}
        </Show>
      </Section>
    </Show>
  );
}

function ProfileAvatarButton(
  props: Pick<ProfileScreenViewProps, 'identity' | 'onChangeAvatar'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <EditPortrait
      name={t`Change avatar`}
      onChange={() => props.onChangeAvatar()}
      testId="profile-change-avatar"
    >
      <ProfileAvatarFigure>
        <DeviceAvatar
          avatarConfig={props.identity?.avatarConfig ?? null}
          seedFallback={props.identity?.profileId ?? 'pending'}
          purpose="profile"
        />
      </ProfileAvatarFigure>
    </EditPortrait>
  );
}

function ProfileIdentityWords(
  props: Pick<
    ProfileScreenViewProps,
    'status' | 'identity' | 'friendsCount' | 'onOpenFriends' | 'profileView'
  >
): JSX.Element {
  return (
    <>
      <ProfileName status={props.status} identity={props.identity} />
      <Show when={props.status !== 'loading'}>
        <ProfileFacts
          friendsCount={props.friendsCount}
          onOpenFriends={props.onOpenFriends}
          joinedAt={props.identity?.joinedAt ?? null}
        />
      </Show>
    </>
  );
}

function ProfileIdentityActions(
  props: Pick<
    ProfileScreenViewProps,
    'onEditProfile' | 'onOpenPrivacy' | 'onShareProfile'
  >
): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="profileActions">
      <Action
        scope="turn"
        purpose="alternative"
        label={t`Edit profile`}
        run={() => props.onEditProfile()}
        dataSet={{ testid: Handles.profileEdit }}
      />
      <Show when={props.onOpenPrivacy !== undefined}>
        <Action
          scope="turn"
          purpose="alternative"
          label={t`Privacy`}
          run={() => props.onOpenPrivacy?.()}
          dataSet={{ testid: 'profile-open-privacy' }}
        />
      </Show>
      <Show when={props.onShareProfile !== undefined}>
        <Action
          scope="turn"
          purpose="alternative"
          label={t`Share`}
          run={() => props.onShareProfile?.()}
          dataSet={{ testid: 'profile-share' }}
        />
      </Show>
    </Section>
  );
}

function ProfileRail(
  props: Pick<
    ProfileScreenViewProps,
    'leaderboard' | 'friendsStats' | 'friendsActions' | 'onOpenSettings'
  >
): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      {props.leaderboard}
      <Collection scope="topic" title={<Trans>People and settings</Trans>}>
        {props.friendsStats}
        {props.friendsActions}
        <Entry
          behavior="open"
          title={t`Settings`}
          description={t`Account, sound and more`}
          identity={<Subject subject="settings" />}
          run={props.onOpenSettings}
        />
      </Collection>
    </>
  );
}

function ProfileScreenRail(props: {
  readonly profile: Pick<
    ProfileScreenViewProps,
    'leaderboard' | 'friendsStats' | 'friendsActions' | 'onOpenSettings'
  >;
}): JSX.Element {
  return (
    <ProfileRail
      leaderboard={props.profile.leaderboard}
      friendsStats={props.profile.friendsStats}
      friendsActions={props.profile.friendsActions}
      onOpenSettings={props.profile.onOpenSettings}
    />
  );
}

/**
 * The player's identity card (picture, name, facts and shortcuts) leads into
 * their stats, recent matches and friends' live rooms. Opponent standings and
 * social destinations share the desktop rail and follow the match record on
 * smaller screens.
 */
export function ProfileScreenView(props: ProfileScreenViewProps): JSX.Element {
  return (
    <Show when={props.status} keyed>
      {(status) => (
        <Show
          when={status !== 'loading'}
          fallback={
            <Page
              purpose="profile"
              route="profile"
              trail={[{ name: <Trans>Profile</Trans> }]}
            >
              <Loading scope="section" />
            </Page>
          }
        >
          <LoadedProfile profile={props} />
        </Show>
      )}
    </Show>
  );
}

function ProfileDetails(props: {
  readonly profile: ProfileScreenViewProps;
  readonly hasTabs: boolean;
  readonly hasFriendsCount: boolean;
}): JSX.Element {
  return (
    <>
      {' '}
      <ProfileNotices
        status={props.profile.status}
        standInName={props.profile.standInName}
        usernameChange={props.profile.usernameChange}
        notice={props.profile.notice}
        onRetry={props.profile.onRetry}
        onChooseUsername={props.profile.onChooseUsername}
      />
      <Show when={props.profile.status !== 'loading'}>
        <ProfileBioMetaView
          reserveStats={props.hasTabs}
          view={props.profile.profileView ?? null}
          hideFriendsCount={props.hasFriendsCount}
          onSelectTab={(tab) => props.profile.onSelectTab?.(tab)}
        />
      </Show>
    </>
  );
}

function LoadedProfile(props: {
  readonly profile: ProfileScreenViewProps;
}): JSX.Element {
  const tabs = createMemo(() => props.profile.tabsContent);
  const friendsCount = createMemo(() => props.profile.friendsCount);
  return (
    <Profile
      subject="self"
      route="profile"
      trail={[{ name: <Trans>Profile</Trans> }]}
      portrait={
        <ProfileAvatarButton
          identity={props.profile.identity}
          onChangeAvatar={props.profile.onChangeAvatar}
        />
      }
      identity={
        <ProfileIdentityWords
          status={props.profile.status}
          identity={props.profile.identity}
          friendsCount={friendsCount()}
          onOpenFriends={
            tabs() === undefined ? undefined : props.profile.onOpenFriends
          }
          profileView={props.profile.profileView}
        />
      }
      actions={
        <ProfileIdentityActions
          onEditProfile={props.profile.onEditProfile}
          onOpenPrivacy={props.profile.onOpenPrivacy}
          onShareProfile={props.profile.onShareProfile}
        />
      }
      related={
        tabs() === undefined ? (
          <ProfileScreenRail profile={props.profile} />
        ) : undefined
      }
    >
      <ProfileDetails
        profile={props.profile}
        hasTabs={tabs() !== undefined}
        hasFriendsCount={friendsCount() !== undefined}
      />
      {tabs() ?? (
        <>
          {props.profile.matchActivity}
          {props.profile.friendsPlaying}
        </>
      )}
    </Profile>
  );
}
