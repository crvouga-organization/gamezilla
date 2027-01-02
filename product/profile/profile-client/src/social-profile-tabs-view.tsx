import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import {
  Section,
  type Topic,
  Topics,
} from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type {
  UserFriendEntry,
  UserFriendsListResult,
  UserProfileViewResult,
} from '@product/profile-shared/social-result-queries';
import { Entries } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch, untrack } from 'solid-js';
import { DeviceAvatar } from './device-avatar';
import { ProfileAchievements } from './profile-achievements';
import { useProfileScreenSlots } from './profile-screen-slots';
import { SocialActivityFeedView } from './social-activity-feed-view';
import { useFirstActivity } from './use-first-activity';
import { useUserActivityFeed, useUserFriendsList } from './use-social-profile';
import { UserProfileAvatar } from './user-profile-avatar';

export type ProfileTabKey =
  | 'activity'
  | 'friends'
  | 'matches'
  | 'stats'
  | 'badges';

function FriendRow(props: { readonly friend: UserFriendEntry }): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const moderation = useModeration();
  const name = () =>
    usernameLabel(moderation(), props.friend.username, props.friend.userId);
  return (
    <Entry
      behavior="visit"
      title={name() || t`Player`}
      description={props.friend.isMutual ? t`Mutual friend` : undefined}
      identity={
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(props.friend.avatarConfig)}
          seedFallback={props.friend.userId}
          name={name()}
          purpose="candidate"
        />
      }
      href={`/profile/user/${props.friend.userId}`}
      navigate={router.push}
    />
  );
}

/**
 * The profile's friends as one titled panel of rows. A friends list runs to
 * a hundred people, so only the rows near the viewport are drawn.
 */
export function FriendsRowsSection(props: {
  readonly friends: readonly UserFriendEntry[];
}): JSX.Element {
  return (
    <Collection
      scope="directory"
      title={<Trans>Friends</Trans>}
      dataSet={{ component: 'FriendsRowsSection' }}
    >
      <Entries
        purpose="activity"
        items={props.friends}
        identify={(friend) => friend.userId}
        describe={(friend) => <FriendRow friend={friend} />}
      />
    </Collection>
  );
}

export type FriendsTabViewProps = {
  /** The person's friends list is still being read. */
  readonly reading: boolean;
  /** The friends list once read, or null while unknown. */
  readonly data: UserFriendsListResult | null;
  readonly isOwnProfile: boolean;
  readonly restricted?: boolean | undefined;
  readonly notDownloaded?: 'offline' | 'failed' | undefined;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
  readonly onFindFriends?: (() => void) | undefined;
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly recommendedFriends?: JSX.Element | undefined;
};

function NoFriendsShown(props: {
  readonly tab: FriendsTabViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="section"
      besideMainAction={props.tab.isOwnProfile}
      read={{
        pending:
          props.tab.reading ||
          (props.tab.data === null && !props.tab.notDownloaded),
        failure:
          props.tab.notDownloaded === undefined
            ? undefined
            : {
                title: <Trans>Friends list could not be loaded</Trans>,
                offline: props.tab.notDownloaded === 'offline',
                retry: () => Promise.resolve(props.tab.onRetry?.()),
                dataSet: { testid: 'profile-friends-unavailable' },
              },
      }}
      subject="friends"
      title={
        props.tab.isOwnProfile && props.tab.data?.total === 0 ? (
          <Trans>No friends yet</Trans>
        ) : (
          <Trans>No visible friends</Trans>
        )
      }
      body={
        props.tab.isOwnProfile ? (
          <Trans>Add friends from search or suggestions below.</Trans>
        ) : (
          <Trans>Privacy settings can limit this list.</Trans>
        )
      }
      action={
        props.tab.isOwnProfile
          ? {
              label: t`Find friends`,
              onClick: () => props.tab.onFindFriends?.(),
            }
          : undefined
      }
    />
  );
}

function PrivateFriends(): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="private"
      title={<Trans>Friends list is private</Trans>}
    />
  );
}

/**
 * The profile's Friends tab, presentational: the rooms friends are playing
 * in, then the friends list (or its loading, private and empty states), and
 * on the person's own profile the friend suggestions under it.
 */
export function FriendsTabView(props: FriendsTabViewProps): JSX.Element {
  const friends = () => props.data?.friends ?? [];
  return (
    <Section purpose="chapter">
      <Show
        when={props.restricted !== true && props.data?.restricted !== true}
        fallback={<PrivateFriends />}
      >
        {props.friendsPlaying}
        <Show
          when={friends().length > 0}
          fallback={<NoFriendsShown tab={props} />}
        >
          <FriendsRowsSection friends={friends()} />
        </Show>
        <Show when={props.isOwnProfile}>{props.recommendedFriends}</Show>
      </Show>
    </Section>
  );
}

function FriendsTabContent(props: {
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
  readonly onFindFriends?: (() => void) | undefined;
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly recommendedFriends?: JSX.Element | undefined;
}): JSX.Element {
  const engine = useSyncEngine();
  const router = useRouter();
  const friendsQuery = useUserFriendsList(() => props.userId);
  const region = createMemo(() => queryRegion(friendsQuery(), (val) => val));
  const reading = () => {
    const r = region();
    return (
      r.kind === 'reading' ||
      (r.kind === 'not_downloaded' && r.sync === 'downloading')
    );
  };
  const restricted = () => {
    const r = region();
    return r.kind === 'denied' || (r.kind === 'ready' && r.values.restricted);
  };
  const notDownloaded = (): 'offline' | 'failed' | undefined => {
    const r = region();
    return r.kind === 'not_downloaded' && r.sync !== 'downloading'
      ? r.sync
      : undefined;
  };
  const data = () => {
    const r = region();
    return r.kind === 'ready' ? r.values : null;
  };
  return (
    <FriendsTabView
      reading={reading()}
      restricted={restricted()}
      notDownloaded={notDownloaded()}
      data={data()}
      isOwnProfile={props.isOwnProfile}
      onRetry={() =>
        props.onRetry ? props.onRetry() : engine.refreshQueries()
      }
      onFindFriends={() =>
        props.onFindFriends ? props.onFindFriends() : router.push('/search')
      }
      friendsPlaying={props.friendsPlaying}
      recommendedFriends={props.recommendedFriends}
    />
  );
}

function MatchesTabContent(props: {
  readonly canView: boolean;
  readonly matchActivity?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.canView}
      fallback={
        <Empty
          scope="section"
          subject="private"
          title={<Trans>Match history is private</Trans>}
        />
      }
    >
      {props.matchActivity ?? (
        <Empty
          scope="section"
          subject="matchmaking"
          title={<Trans>No matches yet</Trans>}
          body={<Trans>Finished matches will appear here.</Trans>}
        />
      )}
    </Show>
  );
}

function StatsTabContent(props: {
  readonly canView: boolean;
  readonly winsOutsideSummary: number | null;
  readonly leaderboard?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.canView}
      fallback={
        <Empty
          scope="section"
          subject="private"
          title={<Trans>Stats are private</Trans>}
        />
      }
    >
      {props.leaderboard ?? (
        <Section purpose="progress">
          <Show when={props.winsOutsideSummary !== null}>
            <Narrative purpose="label">
              <Plural
                value={props.winsOutsideSummary ?? 0}
                one="# win"
                other="# wins"
              />
            </Narrative>
          </Show>
          <Narrative purpose="explanation">
            <Trans>Standings are unavailable for this profile.</Trans>
          </Narrative>
        </Section>
      )}
    </Show>
  );
}

type ActivityFeed = ReturnType<typeof useUserActivityFeed>;

function ActivityTabContent(props: {
  readonly activityFeed?: ActivityFeed | undefined;
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
}): JSX.Element {
  const engine = useSyncEngine();
  const feed =
    untrack(() => props.activityFeed) ??
    useUserActivityFeed(() => props.userId);
  const slots = useProfileScreenSlots();
  const feedRegion = createMemo(() => queryRegion(feed(), (val) => val));
  const firstActivity = useFirstActivity(() => {
    const r = feedRegion();
    return (
      props.isOwnProfile &&
      r.kind === 'ready' &&
      !r.values.restricted &&
      r.values.items.length === 0
    );
  });
  const loading = () => {
    const r = feedRegion();
    return (
      firstActivity() ||
      r.kind === 'reading' ||
      (r.kind === 'not_downloaded' && r.sync === 'downloading')
    );
  };
  const restricted = () => {
    const r = feedRegion();
    return r.kind === 'denied' || (r.kind === 'ready' && r.values.restricted);
  };
  const notDownloaded = (): 'offline' | 'failed' | undefined => {
    const r = feedRegion();
    return r.kind === 'not_downloaded' && r.sync !== 'downloading'
      ? r.sync
      : undefined;
  };
  const feedData = () => {
    const r = feedRegion();
    return r.kind === 'ready' ? r.values : null;
  };
  return (
    <SocialActivityFeedView
      isOwnProfile={props.isOwnProfile}
      loading={loading()}
      restricted={restricted()}
      notDownloaded={notDownloaded()}
      onRetry={() =>
        props.onRetry ? props.onRetry() : engine.refreshQueries()
      }
      items={feedData()?.items ?? []}
      art={{
        game: slots.gameArt,
        user: (userId, name) => (
          <UserProfileAvatar
            profileId={userId}
            name={name}
            purpose="directory"
          />
        ),
      }}
    />
  );
}

function ProfileTabPanel(props: {
  readonly tab: ProfileTabKey;
  readonly isOwnProfile: boolean;
  readonly profileView: UserProfileViewResult | null;
  readonly activity: JSX.Element;
  readonly friends: JSX.Element;
  readonly matchActivity?: JSX.Element | undefined;
  readonly achievements?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.tab === 'activity'}>{props.activity}</Match>
      <Match when={props.tab === 'friends'}>
        <Show
          when={props.profileView?.canViewFriends !== false}
          fallback={<PrivateFriends />}
        >
          {props.friends}
        </Show>
      </Match>
      <Match when={props.tab === 'matches'}>
        <MatchesTabContent
          canView={props.profileView?.canViewMatches !== false}
          matchActivity={props.matchActivity}
        />
      </Match>
      <Match when={props.tab === 'badges'}>{props.achievements}</Match>
      <Match when={props.tab === 'stats'}>
        <StatsTabContent
          canView={props.profileView?.canViewStats !== false}
          winsOutsideSummary={
            props.isOwnProfile ? null : (props.profileView?.winsCount ?? null)
          }
          leaderboard={props.leaderboard}
        />
      </Match>
    </Switch>
  );
}

export type SocialProfileTabsViewProps = {
  readonly isOwnProfile: boolean;
  readonly showBadges?: boolean | undefined;
  readonly activeTab: ProfileTabKey;
  readonly onTabChange: (tab: ProfileTabKey) => void;
  readonly profileView: UserProfileViewResult | null;
  /** The Activity tab's panel, drawn only while that tab is open. */
  readonly activity: JSX.Element;
  /** The Friends tab's panel, drawn only while that tab is open. */
  readonly friends: JSX.Element;
  readonly matchActivity?: JSX.Element | undefined;
  readonly achievements?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
};

/**
 * A profile's Activity / Badges / Friends / Matches / Stats tabs, presentational:
 * the Activity and Friends panels arrive as elements, Matches and Stats are
 * drawn here from the profile view (or locked when it is private). Stats is
 * the standings. Without a board only a visitor needs the win count here,
 * since the owner's summary already includes it.
 * `SocialProfileTabs` wires the panels to the person's feed and friends.
 */
export function SocialProfileTabsView(
  props: SocialProfileTabsViewProps
): JSX.Element {
  const { t } = useLingui();
  const items = (): readonly Topic<ProfileTabKey>[] => [
    { value: 'activity', label: t`Activity` },
    ...(props.showBadges
      ? [{ value: 'badges' as const, label: t`Badges` }]
      : []),
    { value: 'friends', label: t`Friends` },
    { value: 'matches', label: t`Matches` },
    { value: 'stats', label: t`Stats` },
  ];
  return (
    <Topics<ProfileTabKey>
      purpose="sections"
      label={t`Profile sections`}
      current={
        props.activeTab === 'badges' && !props.showBadges
          ? 'activity'
          : props.activeTab
      }
      choose={(next) => props.onTabChange(next)}
      topics={items()}
      keepMounted
      testId="profile-tabs"
    >
      {(tab) => (
        <ProfileTabPanel
          tab={tab}
          isOwnProfile={props.isOwnProfile}
          profileView={props.profileView}
          activity={props.activity}
          friends={props.friends}
          matchActivity={props.matchActivity}
          achievements={props.achievements}
          leaderboard={props.leaderboard}
        />
      )}
    </Topics>
  );
}

function offersBadges(profile: {
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly isFriend?: boolean;
  readonly profileView: UserProfileViewResult | null;
}): boolean {
  const view = profile.profileView;
  if (view === null) return profile.isOwnProfile;
  return (
    (profile.isOwnProfile || profile.isFriend === true) &&
    view.userId === profile.userId &&
    view.canViewProfile &&
    view.canViewMatches &&
    view.canViewStats
  );
}

type SocialProfileTabsProps = {
  readonly isFriend?: boolean;
  readonly activityFeed?: ActivityFeed | undefined;
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly activeTab: ProfileTabKey;
  readonly onTabChange: (tab: ProfileTabKey) => void;
  readonly profileView: UserProfileViewResult | null;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
  readonly onFindFriends?: (() => void) | undefined;
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly recommendedFriends?: JSX.Element | undefined;
  readonly matchActivity?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
};

/** {@link SocialProfileTabsView} with its Activity and Friends panels read from sync. */
export function SocialProfileTabs(props: SocialProfileTabsProps): JSX.Element {
  const showBadges = () => offersBadges(props);
  return (
    <SocialProfileTabsView
      isOwnProfile={props.isOwnProfile}
      showBadges={showBadges()}
      activeTab={props.activeTab}
      onTabChange={props.onTabChange}
      profileView={props.profileView}
      activity={
        <ActivityTabContent
          activityFeed={props.activityFeed}
          userId={props.userId}
          isOwnProfile={props.isOwnProfile}
          onRetry={props.onRetry}
        />
      }
      friends={
        <Show
          keyed
          when={
            (props.isOwnProfile ||
              props.profileView?.userId === props.userId) &&
            props.userId
          }
          fallback={<FriendsTabView reading isOwnProfile={false} data={null} />}
        >
          {(userId) => (
            <FriendsTabContent
              userId={userId}
              isOwnProfile={props.isOwnProfile}
              onRetry={props.onRetry}
              onFindFriends={props.onFindFriends}
              friendsPlaying={props.friendsPlaying}
              recommendedFriends={props.recommendedFriends}
            />
          )}
        </Show>
      }
      matchActivity={props.matchActivity}
      achievements={
        <Show
          keyed
          when={showBadges() && props.activeTab === 'badges' && props.userId}
        >
          {(userId) => (
            <ProfileAchievements userId={userId} owner={props.isOwnProfile} />
          )}
        </Show>
      }
      leaderboard={props.leaderboard}
    />
  );
}
