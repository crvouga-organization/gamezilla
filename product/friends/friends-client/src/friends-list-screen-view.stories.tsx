import { Alerts } from '@platform/ui-semantic-client/semantic-state';
import { RefusedChangeCard } from '@product/app-env-client/refused-change-card';
import type { Friend } from '@product/friends-shared/friends-types';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import { serializeDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import { GameOutlinesContext } from '@product/spaces-client/game-registry-source';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  FriendRequestRow,
  FriendRequestsAsideView,
} from './friend-requests-aside';
import { FriendRequestsEntryView } from './friend-requests-entry';
import {
  FriendsListScreenView,
  type FriendsListScreenViewProps,
} from './friends-list-screen-view';
import {
  FriendRoomJoinView,
  FriendRoomStatusView,
  liveFriendsFirst,
  type PlayingRoom,
  roomsByFriend,
} from './friends-playing-now';

function personId(suffix: string): string {
  return `5a1e0000-0000-4000-8000-0000000000${suffix}`;
}

function friend(
  suffix: string,
  username: string,
  since: string,
  options: { readonly synced?: boolean } = {}
): Friend {
  const userId = personId(suffix);
  return {
    userId,
    username: markWritten('username', username),
    avatarConfig:
      options.synced === false ? null : serializeDefaultAvatarConfig(userId),
    friendsSince: since,
  };
}

const FRIENDS: readonly Friend[] = [
  friend('02', 'jordan_plays', '2026-08-03T12:00:00.000Z'),
  friend('03', 'morgan', '2026-04-12T09:15:00.000Z'),
  friend('10', 'priya_k', '2026-03-28T18:30:00.000Z'),
  friend('04', 'robin_42', '2026-01-15T12:00:00.000Z'),
  friend('11', 'theo', '2025-12-20T21:10:00.000Z'),
  friend('09', 'casey', '2025-12-02T17:00:00.000Z', { synced: false }),
  friend('12', 'nadia', '2025-11-08T14:00:00.000Z'),
  friend('05', 'sam', '2025-09-30T20:45:00.000Z'),
  friend('13', 'kai_99', '2025-08-17T16:20:00.000Z'),
  friend('14', 'ellis', '2025-06-02T19:05:00.000Z'),
  friend('15', 'rowan_b', '2025-03-11T11:40:00.000Z'),
];

function friendNamed(username: string): Friend {
  const found = FRIENDS.find(
    (entry) => storedText(entry.username) === username
  );
  if (found === undefined) throw new Error(`no story friend ${username}`);
  return found;
}

function storyRooms(): readonly PlayingRoom[] {
  return [
    {
      spaceId: '5bace000-0000-4000-8000-000000000010',
      title: 'Friday chess',
      friends: [
        { friend: friendNamed('jordan_plays'), hosting: true },
        { friend: friendNamed('robin_42'), hosting: false },
        { friend: friendNamed('theo'), hosting: false },
      ],
      action: 'join',
      onJoin: fn(),
    },
    {
      spaceId: '5bace000-0000-4000-8000-000000000011',
      title: 'Quick connect four',
      friends: [
        { friend: friendNamed('sam'), hosting: true },
        { friend: friendNamed('priya_k'), hosting: false },
      ],
      action: 'join',
      onJoin: fn(),
    },
    {
      spaceId: '5bace000-0000-4000-8000-000000000012',
      title: null,
      friends: [{ friend: friendNamed('morgan'), hosting: true }],
      action: 'join',
      onJoin: fn(),
    },
  ];
}

const LIVE = roomsByFriend(storyRooms());

const LIVE_FIRST: readonly Friend[] = liveFriendsFirst(FRIENDS, LIVE);

const ASKERS: readonly Friend[] = [
  friend('16', 'quinn', '2026-11-03T09:00:00.000Z'),
  friend('17', 'dana_r', '2026-11-01T18:00:00.000Z'),
];

const MANY_ASKERS = [
  ...ASKERS,
  friend('18', 'riley', '2026-10-31T18:00:00.000Z'),
  friend('19', 'ren', '2026-10-30T18:00:00.000Z'),
  friend('20', 'imani', '2026-10-29T18:00:00.000Z'),
];

function askerById(userId: string): Friend {
  const found = MANY_ASKERS.find((entry) => entry.userId === userId);
  if (found === undefined) throw new Error(`no story asker ${userId}`);
  return found;
}

const ACCEPT = fn();
const DECLINE = fn();

function askerRow(userId: string): JSX.Element {
  const asker = askerById(userId);
  const name = storedText(asker.username);
  return (
    <FriendRequestRow
      profile={asker}
      onOpen={fn()}
      onAccept={() => Promise.resolve(ACCEPT(name))}
      onDecline={() => Promise.resolve(DECLINE(name))}
    />
  );
}

const meta = {
  id: 'screens-friends-list',
  title: 'Screens/Friends/Friends list',
  component: FriendsListScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: {
      exclude: [
        'friends',
        'denial',
        'notice',
        'friendStatus',
        'friendTrailing',
        'playing',
        'aside',
        'requests',
      ],
    },
  },
  args: {
    status: 'ready',
    friends: FRIENDS,
    onOpenFriend: fn(),
    onFindFriends: fn(),
    onRetry: fn(),
  },
} satisfies Meta<typeof FriendsListScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

function renderWithRequests(args: FriendsListScreenViewProps): JSX.Element {
  return (
    <FriendsListScreenView
      status={args.status}
      friends={args.friends}
      denial={args.denial}
      notice={args.notice}
      friendStatus={args.friendStatus}
      friendTrailing={args.friendTrailing}
      playing={args.playing}
      recent={args.recent}
      onPlay={args.onPlay}
      onOpenFriend={args.onOpenFriend}
      onFindFriends={args.onFindFriends}
      onRetry={args.onRetry}
      aside={
        <FriendRequestsAsideView
          incomingIds={ASKERS.map((entry) => entry.userId)}
          outgoingCount={1}
          request={askerRow}
        />
      }
      requests={
        <FriendRequestsEntryView
          incomingIds={ASKERS.map((entry) => entry.userId)}
          request={askerRow}
        />
      }
    />
  );
}

/**
 * Friends are known: one row each, in two titled panels while anyone
 * plays: "Playing now" (friends in one room side by side, its host first)
 * over "Everyone else". Each row is the friend's face and
 * name, and opens their profile; a friend in a live space says which room
 * under their name — the room's own tile, then "Hosting Friday chess" with
 * the online dot — and ends in Join, which goes in; every other row ends
 * in the chevron, so a row never offers two targets (a profile not yet on
 * this device shows its initials). On desktop a column beside the list
 * shows the incoming count and the requests. On a phone the count tops
 * the list and opens the same requests. Each row offers Accept and Decline.
 * Join lives only on the rows. Find friends sits in the header as the page's next step.
 */
export const Populated: Story = {
  args: {
    friends: LIVE_FIRST,
    playing: (item) => LIVE.has(item.userId),
    friendStatus: (item) => (
      <Show when={LIVE.get(item.userId)}>
        {(live) => (
          <FriendRoomStatusView room={live().room} hosting={live().hosting} />
        )}
      </Show>
    ),
    friendTrailing: (item) => (
      <FriendRoomJoinView friend={item} room={LIVE.get(item.userId)?.room} />
    ),
  },
  render: renderWithRequests,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const username of [
      'jordan_plays',
      'robin_42',
      'theo',
      'sam',
      'priya_k',
      'morgan',
    ]) {
      const join = await canvas.findByRole('button', {
        name: `Join @${username}`,
      });
      await expect(join).toHaveTextContent(/^Join$/);
    }
  },
};

/** Answer two different requests without leaving Friends. */
export const AcceptRequest: Story = {
  ...Populated,
  play: async ({ canvasElement }) => {
    ACCEPT.mockClear();
    DECLINE.mockClear();
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('friend-requests-count')
    ).toHaveTextContent('2');
    const phone = canvas.queryByRole('button', { name: /Friend requests/ });
    if (phone) await userEvent.click(phone);
    const page = within(canvasElement.ownerDocument.body);
    for (const button of page.getAllByRole('button', {
      name: /^(Accept|Decline) friend request from /,
    })) {
      const target = button.getBoundingClientRect();
      await expect(
        Math.min(target.width, target.height)
      ).toBeGreaterThanOrEqual(44);
    }
    await userEvent.click(
      await page.findByRole('button', {
        name: 'Accept friend request from @quinn',
      })
    );
    await expect(ACCEPT).toHaveBeenCalledWith('quinn');
    await userEvent.click(
      await page.findByRole('button', {
        name: 'Decline friend request from @dana_r',
      })
    );
    await expect(DECLINE).toHaveBeenCalledWith('dana_r');
  },
};

/** The first read has not finished; the list shows one activity indicator. */
export const Loading: Story = { args: { status: 'loading', friends: [] } };

/** No friends yet: the empty state points at search, the way to make one. */
export const Empty: Story = { args: { friends: [] } };

/** The first sync failed with nothing cached; retry asks for the data again. */
export const Failed: Story = { args: { status: 'failed', friends: [] } };

/**
 * Cached friends stay visible while a later refresh is failing, under a
 * notice that the list may be out of date; Try again asks for it again.
 */
export const FailedWithCachedFriends: Story = {
  args: { status: 'failed' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('friends-stale')).toHaveTextContent(
      'This may be out of date'
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

/** Long names truncate to one line instead of pushing the row apart. */
export const LongNames: Story = {
  args: {
    friends: [
      friend(
        '08',
        'a_really_long_username_that_keeps_going_and_going',
        '2026-11-01T10:00:00.000Z'
      ),
      ...FRIENDS,
    ],
  },
};

/** An anonymous person sees the sign-in way forward instead of the list. */
export const Denied: Story = {
  args: {
    friends: [],
    denial: {
      subject: 'friends',
      title: 'Sign in to add friends',
      body: 'Friends let you find each other and jump into shared spaces.',
      action: { label: 'Sign in', onPress: fn() },
      dataSet: { testid: 'permission-denial', reason: 'requires_account' },
    },
  },
};

/**
 * Pressing a friend opens that friend; Find friends in the header (like the
 * empty state's action) opens search.
 */
export const OpenFriend: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('@morgan'));
    await expect(args.onOpenFriend).toHaveBeenCalledWith(FRIENDS[1]);
    const find = await canvas.findByRole('button', { name: 'Find friends' });
    await userEvent.click(find);
    await expect(args.onFindFriends).toHaveBeenCalled();
  },
};

/**
 * No friends yet, but people have asked: the requests waiting sit beside
 * the empty state on a desktop, and as the Friend requests entry over it on
 * a phone.
 */
export const EmptyWithRequests: Story = {
  args: { friends: [] },
  render: (args) => (
    <FriendsListScreenView
      status={args.status}
      friends={args.friends}
      denial={args.denial}
      notice={args.notice}
      friendStatus={args.friendStatus}
      friendTrailing={args.friendTrailing}
      playing={args.playing}
      onOpenFriend={args.onOpenFriend}
      onFindFriends={args.onFindFriends}
      onRetry={args.onRetry}
      aside={
        <FriendRequestsAsideView
          incomingIds={MANY_ASKERS.map((entry) => entry.userId)}
          outgoingCount={0}
          request={askerRow}
        />
      }
      requests={
        <FriendRequestsEntryView
          incomingIds={MANY_ASKERS.map((entry) => entry.userId)}
          request={askerRow}
        />
      }
    />
  ),
};

/** People beyond the first four can be reached without answering newer requests. */
export const OlderRequests: Story = {
  ...EmptyWithRequests,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const phone = canvas.queryByRole('button', { name: /Friend requests/ });
    if (phone) await userEvent.click(phone);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole('button', { name: /Show more requests/ })
    );
    await expect(
      await page.findByRole('button', {
        name: 'Accept friend request from @imani',
      })
    ).toBeVisible();
    await expect(
      page.queryByRole('button', { name: /Show more requests/ })
    ).toBeNull();
    await expect(page.getByRole('link', { name: /@imani/ })).toHaveFocus();
    await expect(page.getByText('5 requests shown')).toHaveAttribute(
      'aria-live',
      'polite'
    );
  },
};

/** A refused friend change (a removal, say) appears in the page alerts. */
export const RefusedChange: Story = {
  render: (args) => (
    <FriendsListScreenView
      status={args.status}
      friends={args.friends}
      denial={args.denial}
      friendStatus={args.friendStatus}
      friendTrailing={args.friendTrailing}
      playing={args.playing}
      aside={args.aside}
      requests={args.requests}
      onOpenFriend={args.onOpenFriend}
      onFindFriends={args.onFindFriends}
      onRetry={args.onRetry}
      notice={
        <Alerts scope="page" lifetime="event">
          <RefusedChangeCard
            refusal={{
              mutationId: '3b9f0c2e-0000-4000-8000-000000000004',
              mutationName: 'removeFriend',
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
};

/** Live rooms come first. One recent game or lesson for each other active friend. */
export const RecentActivity: Story = {
  args: {
    friends: [
      'jordan_plays',
      'casey',
      'nadia',
      'kai_99',
      'ellis',
      'rowan_b',
    ].map(friendNamed),
    playing: (friend) => LIVE.has(friend.userId),
    friendStatus: Populated.args?.friendStatus,
    friendTrailing: Populated.args?.friendTrailing,
    recent: [
      {
        userId: personId('12'),
        gameId: 'four-in-a-line',
        kind: 'won',
        at: '2026-12-30T12:00:00Z',
        canInvite: true,
      },
      {
        userId: personId('13'),
        gameId: 'cards',
        kind: 'played',
        at: '2026-12-29T12:00:00Z',
        canInvite: true,
      },
      {
        userId: personId('14'),
        gameId: 'checkmate',
        kind: 'lesson',
        at: '2026-12-28T12:00:00Z',
        canInvite: false,
      },
      {
        userId: personId('15'),
        gameId: 'walls',
        kind: 'draw',
        at: '2026-12-27T12:00:00Z',
        canInvite: true,
      },
    ],
    onPlay: fn(async () => undefined),
  },
  render: (args) => (
    <GameOutlinesContext
      value={[
        { id: 'checkmate', title: 'Chess', bots: true },
        { id: 'four-in-a-line', title: 'Connect Four', bots: true },
        { id: 'cards', title: 'Hearts', bots: true },
        { id: 'walls', title: 'Quoridor', bots: true },
      ]}
    >
      {renderWithRequests(args)}
    </GameOutlinesContext>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Recent activity')).toBeVisible();
    await expect(canvas.getByText(/Won Connect Four/)).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Play with @nadia' })
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Play with @ellis' })
    ).toBeNull();
  },
};
