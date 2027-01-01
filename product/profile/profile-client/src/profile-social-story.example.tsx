import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { Emblem } from '@platform/ui-semantic-client/semantic-identity';
import { writtenText } from '@product/moderation-shared/user-written';
import {
  createDefaultAvatarConfig,
  serializeDefaultAvatarConfig,
} from '@product/profile-shared/avatar-config';
import type {
  ActivityFeedItem,
  UserFriendEntry,
  UserFriendsListResult,
  UserProfileViewResult,
} from '@product/profile-shared/social-result-queries';
import type { JSX } from '@solidjs/web';
import { expect, userEvent, within } from 'storybook/test';
import { DeviceAvatar } from './device-avatar';
import { AchievementList } from './profile-achievements';
import {
  STORY_FRIENDS,
  STORY_IDENTITY,
  storyFriend,
} from './profile-story.example';
import { UNREAD_PROFILES_ENGINE } from './profile-unread-engine.example';
import type { ActivityArt } from './social-activity-entry';
import { SocialActivityFeedView } from './social-activity-feed-view';
import {
  FriendsTabView,
  type ProfileTabKey,
  SocialProfileTabs,
  SocialProfileTabsView,
} from './social-profile-tabs-view';

export const STORY_PROFILE_VIEW: UserProfileViewResult = {
  userId: STORY_IDENTITY.profileId,
  username: writtenText('username', 'avery'),
  locationLabel: writtenText('placeName', 'Portland, Oregon, US'),
  playStyle: 'social',
  joinedAt: '2023-11-02T18:00:00.000Z',
  friendsCount: STORY_FRIENDS.length,
  mutualFriendsCount: 0,
  matchesCount: 48,
  winsCount: 27,
  distanceKm: null,
  isPrivateAccount: false,
  canViewProfile: true,
  canViewActivity: true,
  canViewFriends: true,
  canViewMatches: true,
  canViewStats: true,
  canViewPresence: true,
  canSendFriendRequest: false,
  canInviteToSpace: false,
};

export const STORY_NEW_PROFILE_VIEW: UserProfileViewResult = {
  ...STORY_PROFILE_VIEW,
  locationLabel: null,
  playStyle: null,
  friendsCount: 0,
  matchesCount: 0,
  winsCount: 0,
};

export function storyActivityItem(
  partial: Partial<ActivityFeedItem> &
    Pick<ActivityFeedItem, 'id' | 'kind' | 'createdAt'>
): ActivityFeedItem {
  return {
    targetKey: partial.id,
    lessonId: null,
    puzzleTitle: null,
    gameId: null,
    matchResult: null,
    relatedUserId: null,
    relatedUsername: null,
    spaceId: null,
    spaceTitle: null,
    reactions: [],
    myReaction: null,
    ...partial,
  };
}

function storyActivity(): readonly ActivityFeedItem[] {
  return [
    storyActivityItem({
      id: 'match:0f6a0000-0000-4000-8000-000000000002',
      kind: 'match',
      createdAt: '2023-11-14T19:10:00.000Z',
      gameId: 'strategy-game',
      matchResult: 'won',
    }),
    storyActivityItem({
      id: 'match:0f6a0000-0000-4000-8000-000000000003',
      kind: 'match',
      createdAt: '2023-11-14T18:40:00.000Z',
      gameId: 'strategy-game',
      matchResult: 'lost',
    }),
    storyActivityItem({
      id: 'friendship:0f6a0000-0000-4000-8000-000000000004',
      kind: 'friendship',
      createdAt: '2023-11-13T21:00:00.000Z',
      relatedUserId: storyFriend('priya_k').id,
      relatedUsername: writtenText('username', 'priya_k'),
    }),
    storyActivityItem({
      id: 'space_joined:0f6a0000-0000-4000-8000-000000000005',
      kind: 'space_joined',
      createdAt: '2023-11-13T19:30:00.000Z',
      spaceId: '5bace000-0000-4000-8000-000000000010',
      spaceTitle: writtenText('spaceTitle', 'Friday chess'),
    }),
    storyActivityItem({
      id: 'puzzle:0f6a0000-0000-4000-8000-000000000006',
      kind: 'puzzle',
      createdAt: '2023-11-11T17:15:00.000Z',
      gameId: 'box-pusher',
      puzzleTitle: writtenText('puzzleTitle', 'Warehouse One'),
    }),
  ];
}

export const STORY_ACTIVITY_ART: ActivityArt = {
  game: (gameId) => <Emblem subject="game" gameId={gameId} />,
  user: (userId, name) => (
    <DeviceAvatar
      avatarConfig={createDefaultAvatarConfig(userId)}
      seedFallback={userId}
      name={name}
      purpose="directory"
    />
  ),
};

function storyProfileFriends(mutual: boolean): UserFriendEntry[] {
  return STORY_FRIENDS.map((friend, index) => ({
    userId: friend.id,
    username: writtenText('username', friend.name),
    avatarConfig: serializeDefaultAvatarConfig(friend.id),
    isMutual: mutual && index % 2 === 0,
    relation: 'friend',
    liveSpaceId: null,
    liveSpaceTitle: null,
  }));
}

export type StoryFeed = {
  readonly loading?: boolean;
  readonly restricted?: boolean;
  readonly notDownloaded?: 'offline' | 'failed' | undefined;
  readonly items?: readonly ActivityFeedItem[];
};

export type StoryFriendsTab = {
  readonly reading?: boolean;
  readonly restricted?: boolean;
  readonly notDownloaded?: 'offline' | 'failed' | undefined;
  readonly data?: UserFriendsListResult | null;
};

function shownActivity(
  feed: StoryFeed | undefined
): readonly ActivityFeedItem[] {
  return feed?.items ?? (feed?.loading ? [] : storyActivity());
}

function storyAchievements(played: boolean) {
  return {
    played: played ? ['chess', 'connect-four', 'hearts'] : [],
    inSpaces: played ? ['chess'] : [],
    won: played ? ['chess', 'hearts'] : [],
    drew: played,
    rematched: false,
    sharedWin: false,
    gainedRating: played,
  };
}

type StorySocialTabsProps = {
  readonly isFriend?: boolean;
  readonly activeTab: ProfileTabKey;
  readonly onTabChange: (tab: ProfileTabKey) => void;
  readonly isOwnProfile: boolean;
  readonly profileView: UserProfileViewResult | null;
  readonly feed?: StoryFeed | undefined;
  readonly friends?: StoryFriendsTab | undefined;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
  readonly onFindFriends?: (() => void) | undefined;
  readonly friendsPlaying?: JSX.Element | undefined;
  readonly recommendedFriends?: JSX.Element | undefined;
  readonly matchActivity?: JSX.Element | undefined;
  readonly leaderboard?: JSX.Element | undefined;
};

export function StorySocialTabs(props: StorySocialTabsProps): JSX.Element {
  const othersFriends = (): UserFriendEntry[] =>
    storyProfileFriends(!props.isOwnProfile).filter(
      (friend) => friend.username !== props.profileView?.username
    );
  return (
    <SocialProfileTabsView
      isOwnProfile={props.isOwnProfile}
      showBadges={
        (props.isOwnProfile || props.isFriend === true) &&
        props.profileView?.canViewProfile &&
        props.profileView.canViewStats &&
        props.profileView.canViewMatches
      }
      activeTab={props.activeTab}
      onTabChange={props.onTabChange}
      profileView={props.profileView}
      activity={
        <SocialActivityFeedView
          isOwnProfile={props.isOwnProfile}
          loading={props.feed?.loading ?? false}
          restricted={props.feed?.restricted ?? false}
          notDownloaded={props.feed?.notDownloaded}
          onRetry={props.onRetry}
          items={shownActivity(props.feed)}
          art={STORY_ACTIVITY_ART}
        />
      }
      friends={
        <FriendsTabView
          reading={props.friends?.reading ?? false}
          restricted={props.friends?.restricted}
          notDownloaded={props.friends?.notDownloaded}
          onRetry={props.onRetry}
          onFindFriends={props.onFindFriends}
          data={
            props.friends?.data === undefined
              ? {
                  restricted: false,
                  total: othersFriends().length,
                  friends: othersFriends(),
                }
              : props.friends.data
          }
          isOwnProfile={props.isOwnProfile}
          friendsPlaying={props.friendsPlaying}
          recommendedFriends={props.recommendedFriends}
        />
      }
      matchActivity={props.matchActivity}
      achievements={
        <AchievementList
          owner={props.isOwnProfile}
          facts={storyAchievements((props.profileView?.matchesCount ?? 0) > 0)}
        />
      }
      leaderboard={props.leaderboard}
    />
  );
}

export function StoryActivityFacesPending(): JSX.Element {
  return (
    <SyncEngineProvider value={UNREAD_PROFILES_ENGINE}>
      <SocialProfileTabs
        userId={STORY_IDENTITY.profileId}
        isOwnProfile
        activeTab="activity"
        onTabChange={() => undefined}
        profileView={STORY_PROFILE_VIEW}
        activityFeed={() => ({
          availability: 'available',
          value: { restricted: false, items: [...storyActivity()] },
          freshness: {
            validatedAtMs: 1_700_000_000_000,
            ageMs: 0,
            sourceAsOfMs: null,
            status: 'fresh',
          },
          sync: { kind: 'synced' },
          pendingWrites: 0,
        })}
      />
    </SyncEngineProvider>
  );
}

export function visitBadges(view: 'friend' | 'owner' | 'new') {
  return async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: 'Badges' }));
    await expect(
      await canvas.findByTestId('achievement-together')
    ).toHaveTextContent(view === 'new' ? 'Goal' : 'Earned');
    if (view === 'friend') {
      await expect(canvas.queryByText('Goal')).toBeNull();
    } else {
      await expect(canvas.getByTestId('achievement-double')).toHaveTextContent(
        'Goal'
      );
    }
  };
}

type ProfileCanvas = { readonly canvasElement: HTMLElement };

export async function checkFriendDestinations({
  canvasElement,
}: ProfileCanvas) {
  const canvas = within(canvasElement);
  await canvasElement.ownerDocument.fonts.ready;
  const settings = canvas.getByRole('link', { name: /^Settings/ });
  await expect(settings).toHaveAttribute('href', '/more');
  for (const [row, art] of [
    [canvas.getByRole('button', { name: 'All friends' }), 'handshake'],
    [canvas.getByRole('button', { name: /^Find friends/ }), 'magnifier'],
    [settings, 'gear'],
  ] as const) {
    const image = row.querySelector('svg[data-icon-family="artwork"]');
    if (!image) throw new Error(`Missing destination artwork for ${art}`);
    await expect(image).toHaveAttribute('data-art', art);
    await expect(image).toHaveAttribute('aria-hidden', 'true');
    await expect(image.querySelector('path')).toBeVisible();
    const picture = image.getBoundingClientRect();
    await expect(picture.width).toBe(36);
    await expect(picture.height).toBe(36);
    const target = row.getBoundingClientRect();
    await expect(target.width).toBeGreaterThanOrEqual(44);
    await expect(target.height).toBeGreaterThanOrEqual(44);
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  }
}

export async function checkFriendsTarget({ canvasElement }: ProfileCanvas) {
  const page = canvasElement.ownerDocument;
  const canvas = within(canvasElement);
  const friends = canvas.getByRole('button', { name: /^All friends/ });
  await page.fonts.ready;
  await expect(friends).toBeEnabled();
  const box = friends.getBoundingClientRect();
  await expect(box.height).toBeGreaterThanOrEqual(36);
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const cornerPixel = 44 / 2 - 0.5;
  for (const dx of [-cornerPixel, cornerPixel]) {
    for (const dy of [-cornerPixel, cornerPixel]) {
      const hit = page.elementFromPoint(x + dx, y + dy);
      await expect(hit?.closest('button')).toBe(friends);
    }
  }
  const joined = canvas
    .getByText('Joined November 2023')
    .getBoundingClientRect();
  await expect(
    page.elementFromPoint(joined.left + 1, joined.top + 1)?.closest('button')
  ).toBeNull();
}
