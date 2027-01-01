import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import {
  FriendsTabView,
  SocialProfileTabs,
} from '@product/profile-client/social-profile-tabs-view';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

const DESKTOP = { width: 1280, height: 800 };
const PROFILE_ID = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';

type Snapshot =
  | { readonly availability: 'reading' }
  | { readonly availability: 'denied' }
  | {
      readonly availability: 'not_downloaded';
      readonly sync:
        | { readonly kind: 'refreshing' }
        | { readonly kind: 'offline' }
        | {
            readonly kind: 'failed';
            readonly reason: 'incompatible' | 'invalid' | 'error';
          };
    };

const BASE_VIEW: UserProfileViewResult = {
  userId: PROFILE_ID,
  username: markWritten('username', 'alice'),
  locationLabel: null,
  playStyle: null,
  joinedAt: null,
  friendsCount: 0,
  mutualFriendsCount: 0,
  matchesCount: 0,
  winsCount: 0,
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

const STILL = {
  clock: { now: () => Date.parse('2024-01-01T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

function stubRouter(pushed: string[] = []): AppRouter {
  return {
    push: (href) => {
      pushed.push(String(href));
    },
    replace: () => undefined,
    back: () => undefined,
    canGoBack: () => false,
  };
}

function pendingEngine(
  state: Snapshot,
  refresh: () => Promise<void>,
  opened: string[]
): SyncEngine {
  const openQuery: SyncEngine['openQuery'] = (query) => {
    opened.push(query.name);
    return {
      getSnapshot: () => state,
      subscribe: () => () => undefined,
    };
  };

  return fakeSyncEngine({
    openQuery,
    refreshQueries: refresh,
  });
}

function mountTabs(options: {
  readonly tab: 'activity' | 'friends' | 'badges';
  readonly audience?: 'friend' | 'stranger';
  readonly profile?: UserProfileViewResult | null;
  readonly state: Snapshot;
  readonly onRefresh?: () => Promise<void>;
  readonly onRetry?: () => Promise<unknown>;
  readonly onFindFriends?: () => void;
}) {
  const pushed: string[] = [];
  const refresh = options.onRefresh ?? (async () => undefined);
  const opened: string[] = [];
  const engine = pendingEngine(options.state, refresh, opened);

  const view = renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext
        viewport={DESKTOP}
        destination={stubRouter(pushed)}
        collection={DESKTOP}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <SyncEngineProvider value={engine}>
            <SocialProfileTabs
              userId={PROFILE_ID}
              isOwnProfile={options.audience === undefined}
              isFriend={options.audience === 'friend'}
              activeTab={options.tab}
              onTabChange={() => undefined}
              profileView={
                options.profile === undefined ? BASE_VIEW : options.profile
              }
              onRetry={options.onRetry}
              onFindFriends={options.onFindFriends}
            />
          </SyncEngineProvider>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));

  return { view, pushed, opened };
}

test('shows loading instead of false empty state while friends or activity are reading or downloading', () => {
  for (const state of [
    { availability: 'reading' } as const,
    { availability: 'not_downloaded', sync: { kind: 'refreshing' } } as const,
  ]) {
    mountTabs({ tab: 'friends', state });
    expect(screen.queryByText('No friends yet')).toBeNull();
    cleanup();

    mountTabs({ tab: 'activity', state });
    expect(screen.queryByText('No activity yet')).toBeNull();
    cleanup();
  }
});

test('shows private notice when query access is denied', () => {
  mountTabs({
    tab: 'badges',
    audience: 'friend',
    state: { availability: 'denied' },
  });
  expect(screen.getByText('Achievements are private')).toBeVisible();
  expect(screen.queryByText('No achievements yet')).toBeNull();
  cleanup();

  mountTabs({ tab: 'friends', state: { availability: 'denied' } });
  expect(screen.getByText('Friends list is private')).toBeDefined();
  expect(screen.queryByText('No friends yet')).toBeNull();
  cleanup();

  mountTabs({ tab: 'activity', state: { availability: 'denied' } });
  expect(screen.getByText('Activity is private')).toBeDefined();
  expect(screen.queryByText('No activity yet')).toBeNull();
});

test('a visitor cannot open a private list even while the separate list read is pending', () => {
  const { opened } = mountTabs({
    tab: 'friends',
    audience: 'friend',
    profile: { ...BASE_VIEW, canViewFriends: false },
    state: { availability: 'reading' },
  });
  expect(screen.getByText('Friends list is private')).toBeVisible();
  expect(opened).not.toContain('userFriendsList');
});

test('a visitor waits for the current player’s grant before reading friends', () => {
  for (const profile of [null, { ...BASE_VIEW, userId: 'previous' }]) {
    const { opened } = mountTabs({
      tab: 'friends',
      audience: 'stranger',
      profile,
      state: { availability: 'reading' },
    });
    expect(opened).not.toContain('userFriendsList');
    expect(screen.queryByText('No visible friends')).toBeNull();
    expect(screen.queryByText('Friends list is private')).toBeNull();
    cleanup();
  }
  const { opened } = mountTabs({
    tab: 'friends',
    audience: 'stranger',
    profile: BASE_VIEW,
    state: { availability: 'reading' },
  });
  expect(opened).toContain('userFriendsList');
  expect(screen.queryByText('No visible friends')).toBeNull();
});

test('shows offline or failed Failure with Try again calling refreshQueries without empty flash', () => {
  const refreshFriends = mock(async () => undefined);
  mountTabs({
    tab: 'friends',
    state: {
      availability: 'not_downloaded',
      sync: { kind: 'failed', reason: 'error' },
    },
    onRefresh: refreshFriends,
  });
  expect(screen.queryByText('No friends yet')).toBeNull();
  expect(screen.getByTestId('profile-friends-unavailable')).toBeDefined();
  const friendsRetry = screen.getByRole('button', { name: 'Try again' });
  expect(friendsRetry).toHaveAttribute('data-variant', 'outline');
  friendsRetry.click();
  expect(refreshFriends).toHaveBeenCalledTimes(1);
  cleanup();

  const refreshActivity = mock(async () => undefined);
  mountTabs({
    tab: 'activity',
    state: { availability: 'not_downloaded', sync: { kind: 'offline' } },
    onRefresh: refreshActivity,
  });
  expect(screen.queryByText('No activity yet')).toBeNull();
  expect(screen.getByTestId('profile-activity-unavailable')).toBeDefined();
  const activityRetry = screen.getByRole('button', { name: 'Try again' });
  expect(activityRetry).toHaveAttribute('data-variant', 'outline');
  activityRetry.click();
  expect(refreshActivity).toHaveBeenCalledTimes(1);
});

test.each([0, 24])(
  'an empty result with total %i never claims the visitor has seen every friend',
  (total) => {
    renderWithI18n(() => (
      <TaskContext viewport={DESKTOP} destination={stubRouter()}>
        <FriendsTabView
          reading={false}
          isOwnProfile={false}
          data={{ restricted: false, total, friends: [] }}
        />
      </TaskContext>
    ));
    expect(screen.getByText('No visible friends')).toBeVisible();
    expect(screen.queryByText('No friends yet')).toBeNull();
    expect(screen.queryByText('Friends list is private')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Find friends' })).toBeNull();
  }
);

test('only a known zero on the owner profile says No friends yet', () => {
  const [total, setTotal] = createSignal(24);
  renderWithI18n(() => (
    <TaskContext viewport={DESKTOP} destination={stubRouter()}>
      <FriendsTabView
        reading={false}
        isOwnProfile
        data={{ restricted: false, total: total(), friends: [] }}
      />
    </TaskContext>
  ));
  expect(screen.queryByText('No friends yet')).toBeNull();
  setTotal(0);
  flush();
  expect(screen.getByText('No friends yet')).toBeVisible();
});

test('Find friends opens search on the owner’s empty Friends tab', () => {
  const onFindFriends = mock(() => undefined);
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext
        viewport={DESKTOP}
        destination={stubRouter()}
        collection={DESKTOP}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <FriendsTabView
            reading={false}
            data={{ restricted: false, total: 0, friends: [] }}
            isOwnProfile
            onFindFriends={onFindFriends}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));

  screen.getByRole('button', { name: 'Find friends' }).click();
  expect(onFindFriends).toHaveBeenCalledTimes(1);
});

test.each(['profile', 'list'])(
  'a %s restriction hides previously visible friends and activity together',
  (source) => {
    const [restricted, setRestricted] = createSignal(false);
    renderWithI18n(() => (
      <ClockProvider clock={STILL.clock} timers={STILL.timers}>
        <TaskContext
          viewport={DESKTOP}
          destination={stubRouter()}
          collection={DESKTOP}
        >
          <ModerationProvider rules={shippedModerationRules()}>
            <FriendsTabView
              reading={false}
              isOwnProfile={false}
              restricted={source === 'profile' && restricted()}
              friendsPlaying="Morgan is playing"
              data={{
                restricted: source === 'list' && restricted(),
                total: 2,
                friends: [
                  {
                    userId: 'friend-1',
                    username: markWritten('username', 'morgan'),
                    avatarConfig: null,
                    isMutual: true,
                    relation: 'friend',
                    liveSpaceId: null,
                    liveSpaceTitle: null,
                  },
                  {
                    userId: 'friend-without-a-name',
                    username: null,
                    avatarConfig: null,
                    isMutual: false,
                    relation: 'none',
                    liveSpaceId: null,
                    liveSpaceTitle: null,
                  },
                ],
              }}
            />
          </ModerationProvider>
        </TaskContext>
      </ClockProvider>
    ));

    expect(screen.getByText('Mutual friend')).toBeDefined();
    expect(screen.queryByText('Mutual')).toBeNull();
    expect(screen.getByRole('link', { name: 'Player' })).toHaveAttribute(
      'href',
      '/profile/user/friend-without-a-name'
    );
    expect(document.body).not.toHaveTextContent('friend-without-a-name');
    expect(document.body).toHaveTextContent('Morgan is playing');
    setRestricted(true);
    flush();
    expect(screen.getByText('Friends list is private')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/morgan/i);
    expect(screen.queryByText('Mutual friend')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Player' })).toBeNull();
    expect(screen.queryByText('No visible friends')).toBeNull();
  }
);

test('only the open Badges tab requests facts for the visible player', () => {
  const state = { availability: 'reading' } as const;
  expect(mountTabs({ tab: 'activity', state }).opened).not.toContain(
    'userAchievements'
  );
  cleanup();
  for (const options of [
    { audience: 'stranger' as const },
    {
      audience: 'friend' as const,
      profile: { ...BASE_VIEW, canViewStats: false },
    },
    {
      audience: 'friend' as const,
      profile: { ...BASE_VIEW, canViewMatches: false },
    },
    { profile: { ...BASE_VIEW, userId: 'previous' } },
  ]) {
    expect(
      mountTabs({ ...options, tab: 'badges', state }).opened
    ).not.toContain('userAchievements');
    expect(screen.queryByRole('tab', { name: 'Badges' })).toBeNull();
    cleanup();
  }
  const friend = mountTabs({ audience: 'friend', tab: 'badges', state });
  expect(friend.opened).toContain('userAchievements');
  expect(screen.getByRole('status', { busy: true })).toBeVisible();
  expect(screen.queryByText('No achievements yet')).toBeNull();
});

// regression: badges-tab-arrives-after-the-profile
test('the own profile shows all its tabs before the profile numbers are read', () => {
  const state = { availability: 'reading' } as const;
  const names = () =>
    screen.getAllByRole('tab').map((tab) => tab.textContent?.trim());
  mountTabs({ tab: 'activity', profile: null, state });
  const before = names();
  cleanup();
  mountTabs({ tab: 'activity', state });
  expect(before).toEqual(names());
  expect(before).toContain('Badges');
  cleanup();
  mountTabs({ audience: 'friend', tab: 'badges', profile: null, state });
  expect(screen.queryByRole('tab', { name: 'Badges' })).toBeNull();
});
