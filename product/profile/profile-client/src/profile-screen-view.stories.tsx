import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import { moderationAlias } from '@product/moderation-shared/alias';
import {
  markWritten,
  writtenText,
} from '@product/moderation-shared/user-written';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { USERNAME_MAX_LENGTH } from '@product/profile-shared/username';
import type { ComponentProps } from '@solidjs/web';
import { createSignal, merge } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ProfileScreenView } from './profile-screen-view';
import {
  checkFriendDestinations,
  checkFriendsTarget,
  STORY_NEW_PROFILE_VIEW,
  STORY_PROFILE_VIEW,
  StoryActivityFacesPending,
  type StoryFeed,
  type StoryFriendsTab,
  StorySocialTabs,
  visitBadges,
} from './profile-social-story.example';
import {
  STORY_FRIEND_COUNT,
  STORY_IDENTITY,
  StoryFriendsActions,
  StoryFriendsCount,
  StoryFriendsPlaying,
  StoryFriendsStats,
  StoryRefusedAvatar,
  StoryStandings,
} from './profile-story.example';
import type { ProfileTabKey } from './social-profile-tabs-view';

const meta = {
  id: 'screens-profile-tab',
  title: 'Screens/Profile/Profile',
  component: ProfileScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: {
      exclude: ['identity', 'usernameChange', 'notice', 'friendsStats'],
    },
  },
  args: {
    status: 'ready',
    identity: STORY_IDENTITY,
    standInName: null,
    usernameChange: null,
    onChangeAvatar: fn(),
    onEditProfile: fn(),
    onChooseUsername: fn(),
    onOpenSettings: fn(),
    onRetry: fn(),
  },
  render: (args) => (
    <ProfileExample
      account={args}
      friendsPlaying={<StoryFriendsPlaying />}
      friendsStats={<StoryFriendsStats count={STORY_FRIEND_COUNT} />}
      friendsCount={<StoryFriendsCount count={STORY_FRIEND_COUNT} />}
      friendsActions={<StoryFriendsActions />}
    />
  ),
} satisfies Meta<typeof ProfileScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const PrivateDinosaur: Story = {
  args: {
    preferences: { showBadge: false, pet: { ...FIRST_PET, name: 'Blueberry' } },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const pet = await page.findByText('Blueberry');
    await expect(pet).toBeVisible();
    await expect(page.queryByTestId('profile-badge')).toBeNull();
  },
};

export const NoFriends: Story = {
  render: (args) => (
    <ProfileExample
      account={args}
      friendsStats={<StoryFriendsStats count={0} />}
      friendsCount={<StoryFriendsCount count={0} />}
      friendsActions={<StoryFriendsActions />}
    />
  ),
  play: checkFriendDestinations,
};

/**
 * The username is no longer allowed: others see a stable stand-in name until
 * the person chooses a new username, and the profile says so.
 */
export const StandInName: Story = {
  args: {
    identity: {
      ...STORY_IDENTITY,
      username: markWritten('username', 'support_staff'),
    },
    standInName: moderationAlias(STORY_IDENTITY.profileId),
  },
};

/** The profile row has not been read yet: a placeholder holds the name's place. */
export const Loading: Story = { args: { status: 'loading', identity: null } };

/** The first sync failed with nothing cached; retry asks for the data again. */
export const Failed: Story = {
  args: {
    status: 'failed',
    identity: { ...STORY_IDENTITY, username: null, avatarConfig: null },
  },
};

/** A profile composed without the friends sub has no friends row: a real state. */
export const WithoutFriendsSlots: Story = {
  render: (args) => <ProfileExample account={args} />,
};

/** A synthetic account's name carries the server-controlled Bot badge. */
export const Bot: Story = {
  args: {
    identity: {
      ...STORY_IDENTITY,
      username: markWritten('username', 'helper_bot'),
      isBot: true,
    },
  },
};

/** A username change is still being shared with the server. */
export const UsernameChangeSharing: Story = {
  args: { usernameChange: { status: 'pending', online: true } },
};

/** Offline, the username change waits for the connection to return. */
export const UsernameChangeOffline: Story = {
  args: { usernameChange: { status: 'pending', online: false } },
};

/** An avatar change that showed at once and was then refused is told here. */
export const RefusedAvatarChange: Story = {
  render: (args) => (
    <ProfileExample
      account={args}
      notice={<StoryRefusedAvatar />}
      friendsPlaying={<StoryFriendsPlaying />}
      friendsStats={<StoryFriendsStats count={STORY_FRIEND_COUNT} />}
      friendsCount={<StoryFriendsCount count={STORY_FRIEND_COUNT} />}
      friendsActions={<StoryFriendsActions />}
    />
  ),
};

function namedIdentity(username: string) {
  return { ...STORY_IDENTITY, username: markWritten('username', username) };
}

/** A maximum-length handle can wrap, with every character still readable. */
export const LongName: Story = {
  args: { identity: namedIdentity('W'.repeat(USERNAME_MAX_LENGTH)) },
  render: (args) => (
    <ProfileExample
      account={args}
      friendsStats={<StoryFriendsStats count={1284} />}
      friendsCount={<StoryFriendsCount count={1284} />}
      friendsActions={<StoryFriendsActions />}
    />
  ),
};

export const QuickActions: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement);
    await expect(
      page.queryByRole('button', { name: 'Browse spaces' })
    ).not.toBeInTheDocument();
    const portrait = page.getByRole('button', { name: 'Customize your dinosaur' });
    portrait.focus();
    await expect(portrait).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onChangeAvatar).toHaveBeenCalledOnce();
  },
};

/** Edit profile opens the editor menu. */
export const OpenEditProfile: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Edit profile'));
    await expect(args.onEditProfile).toHaveBeenCalledOnce();
  },
};

type ProfileArgs = ComponentProps<typeof ProfileScreenView>;
type ProfileContext = Pick<
  ProfileArgs,
  | 'notice'
  | 'profileView'
  | 'friendsCount'
  | 'friendsStats'
  | 'friendsActions'
  | 'friendsPlaying'
  | 'tabs'
  | 'tabsContent'
>;
function ProfileExample(input: { account: ProfileArgs } & ProfileContext) {
  const profile = merge(() => input.account, input);
  return (
    <ProfileScreenView
      status={profile.status}
      identity={profile.identity}
      preferences={profile.preferences}
      standInName={profile.standInName}
      usernameChange={profile.usernameChange}
      notice={profile.notice}
      friendsStats={profile.friendsStats}
      friendsCount={profile.friendsCount}
      friendsActions={profile.friendsActions}
      friendsPlaying={profile.friendsPlaying}
      matchActivity={profile.matchActivity}
      leaderboard={profile.leaderboard}
      profileView={profile.profileView}
      tabsContent={profile.tabsContent}
      tabs={profile.tabs}
      onOpenFriends={profile.onOpenFriends}
      onShareProfile={profile.onShareProfile}
      onChangeAvatar={profile.onChangeAvatar}
      onEditProfile={profile.onEditProfile}
      onChooseUsername={profile.onChooseUsername}
      onOpenSettings={profile.onOpenSettings}
      onRetry={profile.onRetry}
    />
  );
}

function SocialProfile(props: {
  readonly args: ProfileArgs;
  readonly tab?: ProfileTabKey;
  readonly view: UserProfileViewResult | null;
  readonly friendCount?: number;
  readonly feed?: StoryFeed;
  readonly friends?: StoryFriendsTab;
  readonly standings?: boolean;
  readonly onRetry?: () => Promise<unknown>;
  readonly onFindFriends?: () => void;
}) {
  const [tab, setTab] = createSignal<ProfileTabKey>(
    () => props.tab ?? 'activity'
  );
  const count = () => props.friendCount ?? STORY_FRIEND_COUNT;
  return (
    <ProfileExample
      account={props.args}
      profileView={props.view}
      friendsCount={<StoryFriendsCount count={count()} />}
      friendsStats={<StoryFriendsStats count={count()} />}
      friendsActions={<StoryFriendsActions />}
      tabs={{ active: tab(), choose: setTab }}
      tabsContent={
        <StorySocialTabs
          activeTab={tab()}
          onTabChange={setTab}
          isOwnProfile
          profileView={props.view}
          feed={props.feed}
          friends={props.friends}
          onRetry={props.onRetry ?? props.args.onRetry}
          onFindFriends={props.onFindFriends}
          friendsPlaying={count() > 0 ? <StoryFriendsPlaying /> : undefined}
          leaderboard={
            props.standings === false ? undefined : <StoryStandings />
          }
        />
      }
    />
  );
}

const SOCIAL_ARGS = {
  onOpenFriends: fn(),
  onShareProfile: fn(),
};

export const Social: Story = {
  args: SOCIAL_ARGS,
  render: (args) => <SocialProfile args={args} view={STORY_PROFILE_VIEW} />,
  play: checkFriendsTarget,
};

/** Short panels and newly mounted lists keep the profile at the same offset. */
export const SocialTabScroll: Story = {
  ...Social,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tabs = await canvas.findByRole('tablist', {
      name: 'Profile sections',
    });
    const page = tabs.closest('[data-component="ScreenBodyScroll"]');
    if (!page) throw new Error('Missing profile scroller');
    await document.fonts.ready;
    page.scrollTop +=
      tabs.getBoundingClientRect().top - page.getBoundingClientRect().top - 12;
    const offset = page.scrollTop;
    const top = tabs.getBoundingClientRect().top;
    await expect(offset).toBeGreaterThan(0);
    for (const name of ['Stats', 'Friends', 'Matches', 'Activity']) {
      await userEvent.click(canvas.getByRole('tab', { name }));
      await canvas.findByRole('tab', { name, selected: true });
      await expect(page.scrollTop).toBe(offset);
      await expect(tabs.getBoundingClientRect().top).toBe(top);
    }
  },
};

export const SocialFirstRun: Story = {
  args: { ...SOCIAL_ARGS, identity: namedIdentity('WisePuma650') },
  play: checkFriendsTarget,
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_NEW_PROFILE_VIEW}
      friendCount={0}
      feed={{ items: [] }}
    />
  ),
};

/** The social profile and the activity feed are still being read. */
export const SocialLoading: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile args={args} view={null} feed={{ loading: true }} />
  ),
};

/** The activity is here before a new friend's profile: a stand-in portrait holds the place of their face. */
export const SocialFacesPending: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <ProfileExample
      account={args}
      profileView={STORY_PROFILE_VIEW}
      friendsCount={<StoryFriendsCount count={STORY_FRIEND_COUNT} />}
      friendsStats={<StoryFriendsStats count={STORY_FRIEND_COUNT} />}
      friendsActions={<StoryFriendsActions />}
      tabsContent={<StoryActivityFacesPending />}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(/priya_k/)
    ).toBeVisible();
  },
};

/** A private account says so in its badges; its owner still sees everything. */
export const SocialPrivateAccount: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile
      args={args}
      view={{ ...STORY_PROFILE_VIEW, isPrivateAccount: true }}
    />
  ),
};

/** A long place name wraps inside the identity band. */
export const SocialLongLocation: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile
      args={args}
      view={{
        ...STORY_PROFILE_VIEW,
        locationLabel: writtenText(
          'placeName',
          'Saint-Jean-sur-Richelieu, Quebec, Canada'
        ),
      }}
    />
  ),
};

/**
 * The Friends tab: the rooms friends are playing in now over the friends
 * list, each row their face, name and display name.
 */
export const SocialFriendsTab: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile args={args} view={STORY_PROFILE_VIEW} tab="friends" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const record = canvas.getByRole('button', { name: 'Matches 48' });
    const join = canvas.getByRole('button', { name: 'Join Quick connect four' });
    await expect(record).toBeVisible();
    await expect(join).toBeEnabled();
    await canvasElement.ownerDocument.fonts.ready;
    const viewport = canvasElement.ownerDocument.documentElement;
    if (viewport.clientWidth >= 390 && viewport.clientHeight >= 844) {
      const body = join.closest('[data-component="ScreenBodyScroll"]');
      if (!body) throw new Error('Missing profile scroller');
      await expect(join.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        body.getBoundingClientRect().bottom
      );
    }
  },
};

/** The Friends tab with no friends yet points at search and suggestions. */
export const SocialFriendsTabEmpty: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_NEW_PROFILE_VIEW}
      tab="friends"
      friendCount={0}
      friends={{ data: { restricted: false, total: 0, friends: [] } }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tabs = within(canvas.getByTestId('profile-tabs'));
    await expect(
      await tabs.findByRole('button', { name: 'Find friends' })
    ).toBeVisible();
  },
};

/** The Friends tab while offline shows an offline notice with Try again instead of an empty list. */
export const SocialFriendsTabOffline: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_PROFILE_VIEW}
      tab="friends"
      friends={{ data: null, notDownloaded: 'offline' }}
    />
  ),
};

const retryProfileTab: NonNullable<Story['play']> = async ({
  args,
  canvasElement,
}) => {
  const canvas = within(canvasElement);
  const tabs = within(canvas.getByTestId('profile-tabs'));
  await userEvent.click(await tabs.findByRole('button', { name: 'Try again' }));
  await expect(args.onRetry).toHaveBeenCalledOnce();
};

/** The Friends tab when sync fails shows a failure notice whose Try again retries. */
export const SocialFriendsTabFailed: Story = {
  args: { ...SOCIAL_ARGS, onRetry: fn() },
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_PROFILE_VIEW}
      tab="friends"
      friends={{ data: null, notDownloaded: 'failed' }}
    />
  ),
  play: retryProfileTab,
};

/** The Activity tab when sync fails offers Try again rather than flashing No activity yet. */
export const SocialActivityTabFailed: Story = {
  args: { ...SOCIAL_ARGS, onRetry: fn() },
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_PROFILE_VIEW}
      tab="activity"
      feed={{ items: [], notDownloaded: 'failed' }}
    />
  ),
  play: retryProfileTab,
};

/** The Friends tab while the list is still being read. */
export const SocialFriendsTabLoading: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_PROFILE_VIEW}
      tab="friends"
      friends={{ reading: true, data: null }}
    />
  ),
};

/**
 * The Stats tab: where the person stands among the people they play. The
 * totals stay in the summary over the tabs and are not repeated here.
 */
export const SocialStatsTab: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile args={args} view={STORY_PROFILE_VIEW} tab="stats" />
  ),
  play: async ({ canvasElement }) => {
    const tabs = within(within(canvasElement).getByTestId('profile-tabs'));
    await expect(await tabs.findByText('Standings')).toBeVisible();
    await expect(tabs.queryByText('Win rate')).toBeNull();
  },
};

export const Achievements: Story = { ...Social, play: visitBadges('owner') };

export const AchievementGoals: Story = {
  ...SocialFirstRun,
  play: visitBadges('new'),
};

/** A profile composed without standings shows the totals in the Stats tab instead. */
export const SocialStatsTabTotalsOnly: Story = {
  args: SOCIAL_ARGS,
  render: (args) => (
    <SocialProfile
      args={args}
      view={STORY_PROFILE_VIEW}
      tab="stats"
      standings={false}
    />
  ),
};

/** Pressing the Win rate count in the identity band opens the Stats tab. */
export const SocialOpenStatsFromCounts: Story = {
  args: SOCIAL_ARGS,
  render: (args) => <SocialProfile args={args} view={STORY_PROFILE_VIEW} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Win rate'));
    await expect(
      await canvas.findByRole('tab', { name: 'Stats', selected: true })
    ).toBeVisible();
  },
};

/**
 * Own profile tab with a minimized live space docked above the tab bar
 * under an iPhone bottom safe-area inset.
 */
export const WithMinimizedSpace: Story = {
  parameters: { minimizedSpace: 'live', safeArea: 'iphone' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pill = await canvas.findByTestId('space-miniplayer');
    await expect(pill).toBeVisible();
    if (canvasElement.ownerDocument.documentElement.clientWidth < 768) {
      await expect(pill.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        16
      );
      for (const safeBody of canvasElement.querySelectorAll(
        '[data-tab-viewport] .safeBottom'
      )) {
        await expect(getComputedStyle(safeBody).paddingBottom).toBe('0px');
      }
    }
  },
};
