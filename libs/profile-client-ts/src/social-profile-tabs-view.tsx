import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameLabel } from '@libs/moderation-shared-ts/display';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import type {
  UserFriendEntry,
  UserFriendsListResult,
  UserProfileViewResult,
} from '@libs/profile-shared-ts/social-result-queries';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { queryRegion } from '@pkgs/sync-engine-client-ts/query-region';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { Entries } from '@pkgs/ui-records-client-ts/listing';
import { Summary } from '@pkgs/ui-records-client-ts/summary';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  type Topic,
  Topics,
} from '@pkgs/ui-semantic-client-ts/semantic-selection';
import {
  Empty,
  Failure,
  Loading,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch, untrack } from 'solid-js';
import { DeviceAvatar } from './device-avatar';
import { NO_MATCHES_YET, profileWinRate } from './profile-bio-meta-view';
import { useProfileScreenSlots } from './profile-screen-slots';
import { SocialActivityFeedView } from './social-activity-feed-view';
import { useUserActivityFeed, useUserFriendsList } from './use-social-profile';
import { UserProfileAvatar } from './user-profile-avatar';

export type ProfileTabKey = 'activity' | 'friends' | 'matches' | 'stats';

function FriendRow(props: { readonly friend: UserFriendEntry }): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const moderation = useModeration();
  const name = () =>
    usernameLabel(moderation(), props.friend.username, props.friend.userId);
  return (
    <Entry
      behavior="open"
      title={name() || props.friend.userId}
      description={props.friend.isMutual ? t`Mutual friend` : undefined}
      identity={
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(props.friend.avatarConfig)}
          seedFallback={props.friend.userId}
          name={name()}
          purpose="candidate"
        />
      }
      run={() => router.push(`/profile/user/${props.friend.userId}`)}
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
  readonly onRetry?: (() => void) | undefined;
  readonly onFindFriends?: (() => void) | undefined;
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly recommendedFriends?: JSX.Element | undefined;
};

function FriendsUnavailable(props: {
  readonly cause: 'offline' | 'failed';
  readonly onRetry?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Failure
      scope="section"
      cause={props.cause === 'offline' ? 'offline' : 'failure'}
      title={
        props.cause === 'offline' ? (
          <Trans>Friends list is offline</Trans>
        ) : (
          <Trans>Friends list could not be loaded</Trans>
        )
      }
      body={
        props.cause === 'offline' ? (
          <Trans>Connect to the internet to load friends.</Trans>
        ) : (
          <Trans>Check your connection and try again.</Trans>
        )
      }
      retry={{
        label: <Trans>Try again</Trans>,
        onClick: () => props.onRetry?.(),
      }}
      dataSet={{ testid: 'profile-friends-unavailable' }}
    />
  );
}

/**
 * The profile's Friends tab, presentational: the rooms friends are playing
 * in, then the friends list (or its loading, private and empty states), and
 * on the person's own profile the friend suggestions under it.
 */
export function FriendsTabView(props: FriendsTabViewProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="chapter">
      {props.friendsPlaying}
      <Switch>
        <Match when={props.reading}>
          <Loading scope="section" />
        </Match>
        <Match
          when={props.restricted === true || props.data?.restricted === true}
        >
          <Empty
            scope="section"
            subject="locked"
            title={<Trans>Friends list is private</Trans>}
            body={<Trans>This person keeps their friends list private.</Trans>}
          />
        </Match>
        <Match when={props.notDownloaded}>
          {(cause) => (
            <FriendsUnavailable cause={cause()} onRetry={props.onRetry} />
          )}
        </Match>
        <Match when={(props.data?.friends.length ?? 0) === 0}>
          <Empty
            scope="section"
            subject="friends"
            title={<Trans>No friends yet</Trans>}
            body={
              props.isOwnProfile ? (
                <Trans>Add friends from search or suggestions below.</Trans>
              ) : (
                <Trans>No visible friends to show.</Trans>
              )
            }
            action={
              props.isOwnProfile
                ? {
                    label: t`Find friends`,
                    onClick: () => props.onFindFriends?.(),
                  }
                : undefined
            }
          />
        </Match>
        <Match when={(props.data?.friends.length ?? 0) > 0}>
          <FriendsRowsSection friends={props.data?.friends ?? []} />
        </Match>
      </Switch>
      <Show when={props.isOwnProfile}>{props.recommendedFriends}</Show>
    </Section>
  );
}

function FriendsTabContent(props: {
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly onRetry?: (() => void) | undefined;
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
        props.onRetry ? props.onRetry() : void engine.refreshQueries()
      }
      onFindFriends={() =>
        props.onFindFriends ? props.onFindFriends() : router.push('/search')
      }
      friendsPlaying={props.friendsPlaying}
      recommendedFriends={props.recommendedFriends}
    />
  );
}

function StatsSummary(props: {
  readonly view: UserProfileViewResult | null;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Summary
      state="ready"
      label={t`Match stats`}
      figures={[
        {
          label: <Trans>Matches</Trans>,
          value: String(props.view?.matchesCount ?? NO_MATCHES_YET),
        },
        {
          label: <Trans>Wins</Trans>,
          value: String(props.view?.winsCount ?? NO_MATCHES_YET),
        },
        {
          label: <Trans>Win rate</Trans>,
          value: profileWinRate(props.view) ?? NO_MATCHES_YET,
        },
      ]}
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
          subject="locked"
          title={<Trans>Match history is private</Trans>}
          body={
            <Trans>
              This person restricts who can view their match history.
            </Trans>
          }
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
  readonly view: UserProfileViewResult | null;
  readonly leaderboard?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.canView}
      fallback={
        <Empty
          scope="section"
          subject="locked"
          title={<Trans>Stats are private</Trans>}
          body={<Trans>This person restricts who can view their stats.</Trans>}
        />
      }
    >
      {props.leaderboard ?? <StatsSummary view={props.view} />}
    </Show>
  );
}

type ActivityFeed = ReturnType<typeof useUserActivityFeed>;

function ActivityTabContent(props: {
  readonly activityFeed?: ActivityFeed | undefined;
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly onRetry?: (() => void) | undefined;
}): JSX.Element {
  const engine = useSyncEngine();
  const feed =
    untrack(() => props.activityFeed) ??
    useUserActivityFeed(() => props.userId);
  const slots = useProfileScreenSlots();
  const feedRegion = createMemo(() => queryRegion(feed(), (val) => val));
  const loading = () => {
    const r = feedRegion();
    return (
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
        props.onRetry ? props.onRetry() : void engine.refreshQueries()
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
  readonly profileView: UserProfileViewResult | null;
  readonly activity: JSX.Element;
  readonly friends: JSX.Element;
  readonly matchActivity?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.tab === 'activity'}>{props.activity}</Match>
      <Match when={props.tab === 'friends'}>{props.friends}</Match>
      <Match when={props.tab === 'matches'}>
        <MatchesTabContent
          canView={props.profileView?.canViewMatches !== false}
          matchActivity={props.matchActivity}
        />
      </Match>
      <Match when={props.tab === 'stats'}>
        <StatsTabContent
          canView={props.profileView?.canViewStats !== false}
          view={props.profileView}
          leaderboard={props.leaderboard}
        />
      </Match>
    </Switch>
  );
}

export type SocialProfileTabsViewProps = {
  readonly activeTab: ProfileTabKey;
  readonly onTabChange: (tab: ProfileTabKey) => void;
  readonly profileView: UserProfileViewResult | null;
  /** The Activity tab's panel, drawn only while that tab is open. */
  readonly activity: JSX.Element;
  /** The Friends tab's panel, drawn only while that tab is open. */
  readonly friends: JSX.Element;
  readonly matchActivity?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
};

/**
 * A profile's Activity / Friends / Matches / Stats tabs, presentational:
 * the Activity and Friends panels arrive as elements, Matches and Stats are
 * drawn here from the profile view (or locked when it is private). Stats is
 * the standings; the totals already head the profile, so they are repeated
 * only where no standings are composed.
 * `SocialProfileTabs` wires the panels to the person's feed and friends.
 */
export function SocialProfileTabsView(
  props: SocialProfileTabsViewProps
): JSX.Element {
  const { t } = useLingui();
  const items = (): readonly Topic<ProfileTabKey>[] => [
    { value: 'activity', label: t`Activity` },
    { value: 'friends', label: t`Friends` },
    { value: 'matches', label: t`Matches` },
    { value: 'stats', label: t`Stats` },
  ];
  return (
    <Topics<ProfileTabKey>
      purpose="sections"
      label={t`Profile sections`}
      current={props.activeTab}
      choose={(next) => props.onTabChange(next)}
      topics={items()}
      keepMounted
      testId="profile-tabs"
    >
      {(tab) => (
        <ProfileTabPanel
          tab={tab}
          profileView={props.profileView}
          activity={props.activity}
          friends={props.friends}
          matchActivity={props.matchActivity}
          leaderboard={props.leaderboard}
        />
      )}
    </Topics>
  );
}

/** {@link SocialProfileTabsView} with its Activity and Friends panels read from sync. */
export function SocialProfileTabs(props: {
  readonly activityFeed?: ActivityFeed | undefined;
  readonly userId: string;
  readonly isOwnProfile: boolean;
  readonly activeTab: ProfileTabKey;
  readonly onTabChange: (tab: ProfileTabKey) => void;
  readonly profileView: UserProfileViewResult | null;
  readonly onRetry?: (() => void) | undefined;
  readonly onFindFriends?: (() => void) | undefined;
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly recommendedFriends?: JSX.Element | undefined;
  readonly matchActivity?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <SocialProfileTabsView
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
        <FriendsTabContent
          userId={props.userId}
          isOwnProfile={props.isOwnProfile}
          onRetry={props.onRetry}
          onFindFriends={props.onFindFriends}
          friendsPlaying={props.friendsPlaying}
          recommendedFriends={props.recommendedFriends}
        />
      }
      matchActivity={props.matchActivity}
      leaderboard={props.leaderboard}
    />
  );
}
