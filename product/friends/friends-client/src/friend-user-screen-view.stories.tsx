import { Alerts } from '@platform/ui-semantic-client/semantic-state';
import { RefusedChangeCard } from '@product/app-env-client/refused-change-card';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import {
  markWritten,
  writtenText,
} from '@product/moderation-shared/user-written';
import {
  STORY_PROFILE_VIEW,
  type StoryFeed,
  type StoryFriendsTab,
  StorySocialTabs,
  visitBadges,
} from '@product/profile-client/profile-social-story.example';
import type { ProfileTabKey } from '@product/profile-client/social-profile-tabs-view';
import { serializeDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import {
  FriendLiveSpaceJoinView,
  FriendLiveSpaceStatusView,
} from '@product/spaces-client/friend-live-space';
import { Handles } from '@product/test-ids-shared/handles';
import type { ComponentProps, JSX } from '@solidjs/web';
import { createSignal, merge } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FriendUserScreenView } from './friend-user-screen-view';
import { FriendUserScenario } from './friend-user-success.example';

const MORGAN_ID = '5a1e0000-0000-4000-8000-000000000003';

const PROFILE: FriendProfile = {
  userId: MORGAN_ID,
  username: markWritten('username', 'morgan'),
  avatarConfig: serializeDefaultAvatarConfig(MORGAN_ID),
};

const MORGAN_VIEW: UserProfileViewResult = {
  ...STORY_PROFILE_VIEW,
  userId: MORGAN_ID,
  username: writtenText('username', 'morgan'),
  locationLabel: writtenText('placeName', 'Seattle, Washington, US'),
  playStyle: 'competitive',
  friendsCount: 24,
  mutualFriendsCount: 3,
  matchesCount: 112,
  winsCount: 61,
  distanceKm: 12,
  canSendFriendRequest: true,
  canInviteToSpace: true,
};

const MORGAN_PRIVATE_VIEW: UserProfileViewResult = {
  ...MORGAN_VIEW,
  locationLabel: null,
  playStyle: null,
  friendsCount: null,
  matchesCount: null,
  winsCount: null,
  distanceKm: null,
  isPrivateAccount: true,
  canViewActivity: false,
  canViewFriends: false,
  canViewMatches: false,
  canViewStats: false,
  canViewPresence: false,
};

type FriendUserArgs = ComponentProps<typeof FriendUserScreenView>;

function SocialFriendUser(props: {
  readonly args: FriendUserArgs;
  readonly view: UserProfileViewResult;
  readonly tab?: ProfileTabKey;
  readonly feed?: StoryFeed;
  readonly friends?: StoryFriendsTab;
  readonly notice?: JSX.Element;
  readonly answersConfirm?: boolean;
}) {
  const [tab, setTab] = createSignal<ProfileTabKey>(
    () => props.tab ?? 'activity'
  );
  const social = {
    get notice() {
      return props.notice;
    },
    get profileView() {
      return props.view;
    },
    get tabs() {
      return { active: tab(), choose: setTab };
    },
    get tabsContent() {
      return (
        <StorySocialTabs
          activeTab={tab()}
          onTabChange={setTab}
          isOwnProfile={false}
          isFriend={props.args.status === 'friends'}
          profileView={props.view}
          feed={props.feed}
          friends={props.friends}
        />
      );
    },
  };
  const person = merge(() => props.args, social);
  return (
    <FriendUserScenario
      person={person}
      answersConfirm={props.answersConfirm === true}
    />
  );
}

const resolved = () => fn(() => Promise.resolve());

const nameless = (presence: FriendUserArgs['presence']) => ({
  presence,
  profile: {
    userId: MORGAN_ID,
    username: markWritten('username', ''),
    avatarConfig: null,
  },
});

const meta = {
  id: 'screens-friends-user',
  title: 'Screens/Friends/Friend profile',
  component: FriendUserScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: {
      exclude: ['profile', 'requestOutcome', 'actions', 'denial', 'notice'],
    },
  },
  render: (args) => <SocialFriendUser args={args} view={MORGAN_VIEW} />,
  args: {
    presence: 'shown',
    profile: PROFILE,
    onShareProfile: fn(),
    status: 'none',
    requestOutcome: null,
    actions: {
      addFriend: resolved(),
      confirmRequest: resolved(),
      deleteRequest: resolved(),
      cancelRequest: resolved(),
      unblock: resolved(),
    },
    confirming: null,
    onRetry: fn(),
    onChanged: fn(),
    onRequestRemove: fn(),
    onRequestBlock: fn(),
    onRequestReport: fn(),
    onCancelConfirm: fn(),
    onRemove: resolved(),
    onBlock: resolved(),
    onReport: resolved(),
  },
} satisfies Meta<typeof FriendUserScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A stranger: their face and name, and Add friend. Block is in the menu. */
export const Stranger: Story = {};

/** A pending profile names what is loading. */
export const Loading: Story = { args: nameless('loading') };

/** This device has never synced and the last attempt failed; retry asks again. */
export const Unreachable: Story = { args: nameless('unreachable') };

/** The requested profile does not exist after its scope has answered. */
export const Unavailable: Story = { args: { presence: 'unavailable' } };

/** A synced tombstone explains why this profile cannot be opened. */
export const Deleted: Story = {
  args: nameless('deleted'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('This account was deleted.')).toBeVisible();
    await expect(
      canvas.queryByText(/morgan|5a1e0000/i)
    ).not.toBeInTheDocument();
    await expect(
      canvas.getByRole('heading', { name: 'Account deleted', level: 1 })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Back to friends' })
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Add friend' })
    ).not.toBeInTheDocument();
  },
};

function outgoing(requestOutcome: FriendUserArgs['requestOutcome']) {
  return { status: 'pending_outgoing', requestOutcome } as const;
}

/** A confirmed request can still be cancelled. */
export const RequestSent: Story = { args: outgoing({ status: 'confirmed' }) };

/** The request is still being shared with the server. */
export const RequestSharing: Story = {
  args: outgoing({ status: 'pending', online: true }),
};

/** Offline, the request waits for the connection to return. */
export const RequestWaitingForConnection: Story = {
  args: outgoing({ status: 'pending', online: false }),
};

/** The server refused the request and says why. */
export const RequestRefused: Story = {
  args: { requestOutcome: { status: 'rejected', code: 'FRIENDS_COOLDOWN' } },
};

/** They asked first: Accept or Decline their request. */
export const RequestReceived: Story = { args: { status: 'pending_incoming' } };

/** Already friends: the status pill, with Remove friend in the menu. */
export const Friends: Story = { args: { status: 'friends' } };

/**
 * Blocked by me: Unblock is the only action left, and a note under the
 * identity says what the block does and that Unblock undoes it.
 */
export const BlockedByMe: Story = {
  args: { status: 'blocked_by_me' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: /unblock/i });
    await expect(
      await canvas.findByTestId('friend-profile-blocked')
    ).toHaveTextContent('You blocked @morgan.');
    await expect(canvas.queryByTestId('friend-profile-share')).toBeNull();
    await expect(canvas.queryByTestId('profile-tabs')).toBeNull();
  },
};

/**
 * They blocked me: nothing can be done here, and nothing says why (a
 * blocked person is never told).
 */
export const BlockedByThem: Story = {
  args: { status: 'blocked_by_them' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Unavailable');
    await expect(canvas.queryByTestId('friend-profile-blocked')).toBeNull();
  },
};

/** Removing a friend asks first. */
export const ConfirmRemove: Story = {
  args: { status: 'friends', confirming: 'remove' },
};

/** Blocking asks first, and says what it stops. */
export const ConfirmBlock: Story = { args: { confirming: 'block' } };

/** Reporting asks for a reason in one unified dialog before blocking. */
export const ConfirmReport: Story = {
  args: { confirming: 'report' },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const submit = await body.findByTestId(
      Handles.friendBlockConfirm('morgan')
    );
    await expect(submit).toBeDisabled();
    for (const label of ['Offensive content', 'Harassment', 'Spam']) {
      await expect(
        await body.findByRole('radio', { name: label })
      ).toBeVisible();
    }
    await userEvent.click(
      await body.findByTestId(Handles.friendReportReason('harassment'))
    );
    await expect(submit).toBeEnabled();
  },
};

/** A refused friend change (an unblock, say) appears in the page alerts. */
export const RefusedChange: Story = {
  render: (args) => (
    <SocialFriendUser
      args={args}
      view={MORGAN_VIEW}
      notice={
        <Alerts scope="page" lifetime="event">
          <RefusedChangeCard
            refusal={{
              mutationId: '3b9f0c2e-0000-4000-8000-000000000003',
              mutationName: 'unblockUser',
              code: 'FORBIDDEN',
              message: 'Forbidden',
              meta: null,
            }}
            onDismiss={() => undefined}
          />
        </Alerts>
      }
    />
  ),
  args: {
    status: 'blocked_by_me',
  },
};

/** A valid maximum-length identity must remain readable on a phone. */
export const LongName: Story = {
  args: {
    profile: {
      ...PROFILE,
      username: markWritten('username', 'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww'),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const handle = `@${'w'.repeat(32)}`;
    const title = canvas.getByRole('heading', { level: 1, name: 'Player' });
    const heading = await canvas.findByRole('heading', { name: handle });
    await expect(heading).toHaveAttribute(
      'data-testid',
      Handles.friendUserUsername
    );
    await canvasElement.ownerDocument.fonts.ready;
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    await expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth);
    await expect(heading.scrollHeight).toBeLessThanOrEqual(
      heading.clientHeight
    );
  },
};

/** Their username is no longer allowed: the profile shows their stable stand-in name. */
export const MaskedName: Story = {
  args: {
    profile: { ...PROFILE, username: markWritten('username', 'support_staff') },
  },
};

/** An anonymous person sees the sign-in way forward instead of the profile. */
export const Denied: Story = {
  args: {
    denial: {
      subject: 'friends',
      title: 'Sign in to add friends',
      body: 'Friends let you find each other and jump into shared spaces.',
      action: { label: 'Sign in', onPress: fn() },
      dataSet: { testid: 'permission-denial', reason: 'requires_account' },
    },
  },
};

/** A failed remove keeps the confirmation open with a retryable error. */
export const RemoveFailed: Story = {
  args: {
    status: 'friends',
    confirming: 'remove',
    onRemove: fn(() => Promise.reject(new Error('offline'))),
  },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.friendRemoveConfirm('morgan'))
    );
    await expect(
      await body.findByText(
        "You're still friends. Check your connection and try again."
      )
    ).toBeVisible();
    await expect(args.onRemove).toHaveBeenCalledOnce();
  },
};

/** Removal is acknowledged in place until the person chooses Done. */
export const RemoveSucceeded: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_VIEW} answersConfirm />
  ),
  args: { status: 'friends', confirming: 'remove', onRemove: resolved() },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.friendRemoveConfirm('morgan'))
    );
    await expect(await body.findByText('Friend removed')).toBeVisible();
    await expect(args.onRemove).toHaveBeenCalledOnce();
    await expect(args.onCancelConfirm).not.toHaveBeenCalled();
  },
};

/** Blocking is acknowledged in place, preserving the route to unblock later. */
export const BlockSucceeded: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_VIEW} answersConfirm />
  ),
  args: { confirming: 'block', onBlock: resolved() },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.friendBlockConfirm('morgan'))
    );
    await expect(await body.findByText('@morgan is blocked')).toBeVisible();
    await expect(args.onBlock).toHaveBeenCalledOnce();
    await expect(args.onCancelConfirm).not.toHaveBeenCalled();
  },
};

/** A failed block offers a retry without leaving the person's profile. */
export const BlockFailed: Story = {
  args: {
    confirming: 'block',
    onBlock: fn(() => Promise.reject(new Error('offline'))),
  },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.friendBlockConfirm('morgan'))
    );
    await expect(await body.findByText("Couldn't block @morgan")).toBeVisible();
    const dialog = await body.findByRole('dialog', { name: 'Block @morgan?' });
    const retry = within(dialog).getByRole('button', { name: 'Block' });
    await expect(retry).toBeEnabled();
    await expect(args.onBlock).toHaveBeenCalledOnce();
  },
};

/** After acknowledging removal, the same profile offers Add friend. */
export const RemoveDismissed: Story = {
  ...RemoveSucceeded,
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.friendRemoveConfirm('morgan'))
    );
    await userEvent.click(
      await body.findByTestId(Handles.friendRemoveDone('morgan'))
    );
    await expect(
      body.queryByTestId(Handles.friendRemoveSuccess('morgan'))
    ).not.toBeInTheDocument();
    await expect(
      await body.findByTestId(Handles.friendAdd('morgan'))
    ).toBeVisible();
    await expect(
      await body.findByTestId(Handles.friendUserUsername)
    ).toHaveTextContent('@morgan');
    await expect(args.onCancelConfirm).toHaveBeenCalledOnce();
  },
};

/** After acknowledging a block, the same profile offers Unblock. */
export const BlockDismissed: Story = {
  ...BlockSucceeded,
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.friendBlockConfirm('morgan'))
    );
    await userEvent.click(
      await body.findByTestId(Handles.friendBlockDone('morgan'))
    );
    await expect(
      body.queryByTestId(Handles.friendBlockSuccess('morgan'))
    ).not.toBeInTheDocument();
    await expect(
      await body.findByTestId(Handles.friendUnblock('morgan'))
    ).toBeVisible();
    await expect(
      await body.findByTestId(Handles.friendUserUsername)
    ).toHaveTextContent('@morgan');
    await expect(args.onCancelConfirm).toHaveBeenCalledOnce();
  },
};

/**
 * A stranger's full profile: display name, bio, location, distance, play
 * style, mutual friends, favorite games and interests, their counts, Add
 * friend and Share profile, then their activity timeline (no composer, no
 * Delete: it is not their own).
 */
export const SocialStranger: Story = {};

/** A friend who is hosting now: the room under their name, and Join beside Share profile. */
export const SocialFriend: Story = {
  args: { status: 'friends' },
  render: (args) => (
    <SocialFriendUser
      args={{
        ...args,
        liveStatus: <FriendLiveSpaceStatusView hosting title="Friday chess" />,
        liveAction: (
          <FriendLiveSpaceJoinView action="join" prominent onPress={fn()} />
        ),
      }}
      view={MORGAN_VIEW}
    />
  ),
};

/** Their activity is still being read. */
export const SocialActivityLoading: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_VIEW} feed={{ loading: true }} />
  ),
};

/** Nothing in their activity yet. */
export const SocialActivityEmpty: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_VIEW} feed={{ items: [] }} />
  ),
};

/**
 * A private account seen by a stranger: the Private account badge, no
 * counts, and the activity feed says it is private.
 */
export const SocialPrivateAccount: Story = {
  render: (args) => (
    <SocialFriendUser
      args={args}
      view={MORGAN_PRIVATE_VIEW}
      feed={{ restricted: true, items: [] }}
    />
  ),
};

/** Their friends list, with mutual friends tagged. */
export const SocialFriendsTab: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_VIEW} tab="friends" />
  ),
};

/** Their friends list is private. */
export const SocialFriendsTabPrivate: Story = {
  render: (args) => (
    <SocialFriendUser
      args={args}
      view={MORGAN_PRIVATE_VIEW}
      tab="friends"
      friends={{ data: { restricted: true, total: 0, friends: [] } }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Friends list is private')
    ).toBeVisible();
    await expect(canvas.queryByText('No visible friends')).toBeNull();
  },
};

/** The visitor has no visible friends to browse. */
export const SocialFriendsTabEmpty: Story = {
  render: (args) => (
    <SocialFriendUser
      args={args}
      view={{ ...MORGAN_VIEW, friendsCount: 0, mutualFriendsCount: 0 }}
      tab="friends"
      friends={{ data: { restricted: false, total: 0, friends: [] } }}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No visible friends')).toBeVisible();
    await expect(canvas.queryByText('No friends yet')).toBeNull();
    await expect(canvas.queryByText(/mutual friend/i)).toBeNull();
  },
};

/** Their match history is private. */
export const SocialMatchesTabPrivate: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_PRIVATE_VIEW} tab="matches" />
  ),
};

/** Their stats summed up: matches, wins and win rate. */
export const SocialStatsTab: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_VIEW} tab="stats" />
  ),
};

export const Badges: Story = { ...Friends, play: visitBadges('friend') };

/** Their stats are private. */
export const SocialStatsTabPrivate: Story = {
  render: (args) => (
    <SocialFriendUser args={args} view={MORGAN_PRIVATE_VIEW} tab="stats" />
  ),
};

/** The header's More menu on a friend: Remove friend, Block and one unified Report action. */
export const FriendMenu: Story = {
  args: { status: 'friends' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'More' }));
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText('Remove friend')).toBeVisible();
    await expect(await body.findByText('Block')).toBeVisible();
    await expect(await body.findByText('Report and block')).toBeVisible();
    for (const label of [
      'Report offensive content and block',
      'Report harassment and block',
      'Report spam and block',
    ]) {
      await expect(body.queryByText(label)).toBeNull();
    }
  },
};
