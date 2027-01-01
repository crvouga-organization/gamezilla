import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action, Activate } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { EditPortrait } from '@platform/ui-semantic-client/semantic-portrait';
import { Profile } from '@platform/ui-semantic-client/semantic-profile';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Alert,
  Alerts,
  Failure,
  Loading,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import type { UserWritten } from '@product/moderation-shared/user-written';
import type { AvatarConfig } from '@product/profile-shared/avatar-config';
import type { ProfileAppearance } from '@product/profile-shared/profile-appearance';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { DeviceAvatar } from './device-avatar';
import {
  ProfileAppearanceCard,
  visibleAppearance,
} from './profile-appearance-card';
import { ProfileAvatarFigure } from './profile-avatar-figure';
import {
  ProfileBioFacts,
  type ProfileTabChoice,
} from './profile-bio-meta-view';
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
  /** The last username change while it is still being shared. */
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
  readonly preferences?: ProfileAppearance | undefined;
  readonly tabsContent?: JSX.Element | undefined;
  readonly tabs?: ProfileTabChoice | undefined;
  readonly onOpenFriends?: (() => void) | undefined;
  readonly onShareProfile?: (() => void) | undefined;
  readonly onChangeAvatar: () => void;
  readonly onEditProfile: () => void;
  /** Opens the username form (`/profile/handle`). */
  readonly onChooseUsername?: (() => void) | undefined;
  /** Opens Settings (sound, account and the rest). */
  readonly onOpenSettings: (href: string) => void;
  readonly onRetry: () => Promise<unknown>;
};

function ProfileName(
  props: Pick<ProfileScreenViewProps, 'status' | 'identity'>
): JSX.Element {
  return (
    <Section purpose="profileName">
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
    | 'onChooseUsername'
    | 'onRetry'
  >
): JSX.Element {
  return (
    <>
      <Show when={props.status === 'failed'}>
        <Failure
          read="absent"
          scope="section"
          title={<Trans>Your profile could not be loaded</Trans>}
          retry={() => props.onRetry()}
          dataSet={{ testid: 'profile-load-error' }}
        />
      </Show>
      <Alerts scope="page" lifetime="event">
        <Show when={props.standInName}>
          {(alias) => (
            <StandInNoticeView
              alias={alias()}
              onChooseUsername={props.onChooseUsername}
            />
          )}
        </Show>
      </Alerts>
      {props.notice}
      <UsernameChangeFeedbackView change={props.usernameChange} />
    </>
  );
}

function StandInNoticeView(props: {
  readonly alias: string;
  readonly onChooseUsername?: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const notice = (alias: string) =>
    t`Other people see you as ${alias} until you choose a new username`;
  return (
    <Alert
      severity="neutral"
      action={
        props.onChooseUsername === undefined
          ? undefined
          : {
              label: t`Choose a username`,
              run: () => props.onChooseUsername?.(),
              dataSet: { testid: Handles.profileStandInAction },
            }
      }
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
      timeZone: 'UTC',
    }).format(date);
  };
}

function ProfileFriendsFact(props: {
  readonly count: JSX.Element;
  readonly onOpenFriends: (() => void) | undefined;
  readonly waiting: boolean;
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
          disabled={props.waiting}
          testId={props.waiting ? undefined : Handles.profileFriendsStats}
        >
          <Section purpose="supplement">{fact()}</Section>
        </Activate>
      )}
    </Show>
  );
}

function ProfileFacts(props: {
  readonly friendsCount: JSX.Element | undefined;
  readonly onOpenFriends: (() => void) | undefined;
  readonly waiting: boolean;
  readonly joinedAt: string | null;
}): JSX.Element {
  const joined = useJoinedLabel(() => props.joinedAt);
  const month = () => joined() ?? '–';
  return (
    <Section
      purpose="biography"
      testId={Handles.profileFacts}
      dataSet={{ kind: 'profile-facts' }}
    >
      <Show when={props.friendsCount !== undefined}>
        <ProfileFriendsFact
          count={props.friendsCount}
          onOpenFriends={props.onOpenFriends}
          waiting={props.waiting}
        />
      </Show>
      <Narrative purpose="metadata">
        <Trans>Joined {month()}</Trans>
      </Narrative>
    </Section>
  );
}

function ProfileAvatarButton(
  props: Pick<
    ProfileScreenViewProps,
    'identity' | 'onChangeAvatar' | 'preferences'
  >
): JSX.Element {
  const { t } = useLingui();
  return (
    <EditPortrait
      name={t`Customize your dinosaur`}
      onChange={() => props.onChangeAvatar()}
      testId="profile-change-avatar"
    >
      <ProfileAvatarFigure>
        <DeviceAvatar
          avatarConfig={
            props.preferences?.pet
              ? {
                  style: 'dinosaur',
                  seed: '',
                  options: props.preferences.pet.look,
                }
              : (props.identity?.avatarConfig ?? null)
          }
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
    'status' | 'identity' | 'friendsCount' | 'onOpenFriends'
  >
): JSX.Element {
  return (
    <>
      <ProfileName status={props.status} identity={props.identity} />
      <ProfileFacts
        friendsCount={
          props.status === 'loading' && props.friendsCount !== undefined ? (
            <Phrase purpose="label">–</Phrase>
          ) : (
            props.friendsCount
          )
        }
        onOpenFriends={props.onOpenFriends}
        waiting={props.status === 'loading'}
        joinedAt={
          props.status === 'loading' ? null : (props.identity?.joinedAt ?? null)
        }
      />
    </>
  );
}

function ProfileIdentityActions(
  props: Pick<
    ProfileScreenViewProps,
    | 'status'
    | 'identity'
    | 'onEditProfile'
    | 'onShareProfile'
    | 'onChangeAvatar'
  >
): JSX.Element {
  const { t } = useLingui();
  const shareable = () => props.status === 'ready' && props.identity !== null;
  return (
    <Section purpose="profileActions">
      <Action
        scope="turn"
        purpose={props.status === 'failed' ? 'alternative' : 'primary'}
        label={t`Dinosaur studio`}
        run={() => props.onChangeAvatar()}
        dataSet={{ testid: 'profile-dinosaur-studio' }}
      />
      <Action
        scope="turn"
        purpose="alternative"
        label={t`Edit profile`}
        run={() => props.onEditProfile()}
        dataSet={{ testid: Handles.profileEdit }}
      />
      <Show when={props.onShareProfile !== undefined}>
        <Action
          scope="turn"
          purpose="support"
          label={t`Share`}
          name={t`Share profile`}
          task="share"
          disabled={!shareable()}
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
          behavior="visit"
          title={t`Settings`}
          description={t`Account, sound and more`}
          identity={<Subject subject="settings" />}
          href="/more"
          navigate={props.onOpenSettings}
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

function useOwnerAppearance(props: ProfileScreenViewProps) {
  return createMemo((): ProfileAppearance => {
    if (props.status !== 'ready' || !props.identity)
      return visibleAppearance(null);
    return (
      props.preferences ??
      visibleAppearance(
        props.profileView?.userId === props.identity.profileId
          ? props.profileView
          : null
      )
    );
  });
}

/**
 * The player's identity card (picture, name, facts, Edit profile and Share)
 * leads into what they shared about themselves and their numbers, then the
 * tabs. On a desktop the about-and-numbers summary heads a second column
 * beside the tabs. Without tabs the match record and friends' live rooms are
 * the main column and the ways elsewhere the rail. The page keeps this shape
 * while the profile is still being read.
 */
export function ProfileScreenView(props: ProfileScreenViewProps): JSX.Element {
  const tabs = createMemo(() => props.tabsContent);
  const friendsCount = createMemo(() => props.friendsCount);
  const tabbed = () => tabs() !== undefined;
  const preferences = useOwnerAppearance(props);
  return (
    <Profile
      subject="self"
      route="profile"
      trail={[{ name: <Trans>Profile</Trans> }]}
      portrait={
        <ProfileAvatarButton
          identity={props.identity}
          preferences={preferences()}
          onChangeAvatar={props.onChangeAvatar}
        />
      }
      identity={
        <ProfileAppearanceCard owner preferences={preferences()}>
          <ProfileIdentityWords
            status={props.status}
            identity={props.identity}
            friendsCount={friendsCount()}
            onOpenFriends={tabbed() ? props.onOpenFriends : undefined}
          />
        </ProfileAppearanceCard>
      }
      actions={
        <ProfileIdentityActions
          onChangeAvatar={props.onChangeAvatar}
          status={props.status}
          identity={props.identity}
          onEditProfile={props.onEditProfile}
          onShareProfile={props.onShareProfile}
        />
      }
      summary={
        tabbed() ? (
          <ProfileSummary
            profile={props}
            hasFriendsCount={friendsCount() !== undefined}
          />
        ) : undefined
      }
      related={
        tabbed() || props.status === 'loading' ? undefined : (
          <ProfileScreenRail profile={props} />
        )
      }
    >
      <ProfileBody profile={props} tabs={tabs()} />
    </Profile>
  );
}

function ProfileSummary(props: {
  readonly profile: ProfileScreenViewProps;
  readonly hasFriendsCount: boolean;
}): JSX.Element {
  return (
    <ProfileBioFacts
      reserveStats
      view={props.profile.profileView ?? null}
      hideFriendsCount={props.hasFriendsCount}
      tabs={props.profile.tabs}
    />
  );
}

function ProfileBody(props: {
  readonly profile: ProfileScreenViewProps;
  readonly tabs: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.profile.status !== 'loading'}
      fallback={
        <Loading scope="section" caption={<Trans>Loading profile…</Trans>} />
      }
    >
      <ProfileNotices
        status={props.profile.status}
        standInName={props.profile.standInName}
        usernameChange={props.profile.usernameChange}
        notice={props.profile.notice}
        onChooseUsername={props.profile.onChooseUsername}
        onRetry={props.profile.onRetry}
      />
      {props.tabs ?? (
        <>
          {props.profile.matchActivity}
          {props.profile.friendsPlaying}
        </>
      )}
    </Show>
  );
}
