import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  FriendRequestRow,
  FriendRequestsAsideView,
} from '@product/friends-client/friend-requests-aside';
import { FriendsListScreenView } from '@product/friends-client/friends-list-screen-view';
import {
  FriendRoomJoinView,
  FriendRoomStatusView,
  FriendsPlayingNowView,
  liveFriendsFirst,
  type PlayingRoom,
  roomsByFriend,
} from '@product/friends-client/friends-playing-now';
import type { RecentPlay } from '@product/friends-shared/friend-activity-query';
import type { Friend } from '@product/friends-shared/friends-types';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { moderationAlias } from '@product/moderation-shared/alias';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';

import { cleanup, within } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function friend(suffix: string, username: string): Friend {
  return {
    userId: `5a1e0000-0000-4000-8000-0000000000${suffix}`,
    username: markWritten('username', username),
    avatarConfig: null,
    friendsSince: '2026-01-01T00:00:00.000Z',
  };
}

const JORDAN = friend('02', 'jordan_plays');
const ROBIN = friend('04', 'robin_42');
const SAM = friend('05', 'sam');
const MORGAN = friend('03', 'morgan');
const QUINN = friend('16', 'quinn');

const ROOMS: readonly PlayingRoom[] = [
  {
    spaceId: 'space-friday-chess',
    title: 'Friday chess',
    friends: [
      { friend: JORDAN, hosting: true },
      { friend: ROBIN, hosting: false },
    ],
    action: 'join',
    onJoin: () => undefined,
  },
  {
    spaceId: 'space-quick-connect-four',
    title: 'Quick connect four',
    friends: [{ friend: SAM, hosting: true }],
    action: 'join',
    onJoin: () => undefined,
  },
];

function renderWide(ui: () => JSX.Element): HTMLElement {
  const harness = createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 1440, height: 900 }}
        destination={router}
        collection={{ width: 1440, height: 900 }}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          {ui()}
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}

function buttonsNamed(root: ParentNode, name: string): number {
  return [...root.querySelectorAll('button')].filter(
    (button) => button.textContent?.trim() === name
  ).length;
}

function roomTiles(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('[data-component="MonogramTile"]')];
}

// regression: profile-playing-now-duplicate-join
test('two friends in one room offer one way into it', () => {
  const container = renderWide(() => <FriendsPlayingNowView rooms={ROOMS} />);
  expect(buttonsNamed(container, 'Join')).toBe(ROOMS.length);
  const panel = within(container);
  for (const name of ['Join Friday chess', 'Join Quick connect four']) {
    expect(panel.getByRole('button', { name }).textContent).toBe('Join');
  }
});

test('Open uses the moderated host name for an untitled room', () => {
  const host = friend('07', 'support_staff');
  const room: PlayingRoom = {
    spaceId: 'host-space',
    title: null,
    friends: [{ friend: host, hosting: true }],
    action: 'open',
    onJoin: () => undefined,
  };
  const panel = renderWide(() => <FriendsPlayingNowView rooms={[room]} />);
  const name = `Open ${moderationAlias(host.userId)}’s space`;
  expect(within(panel).getByRole('button', { name }).textContent).toBe('Open');
});

test('friends distinguish rooms with the same title or an unknown host', () => {
  const rooms: PlayingRoom[] = [
    ...ROOMS.map((room) => ({ ...room, title: 'Game night' })),
    {
      spaceId: 'guest-only',
      title: null,
      friends: [{ friend: MORGAN, hosting: false }],
      action: 'join',
      onJoin: () => undefined,
    },
  ];
  const panel = within(
    renderWide(() => <FriendsPlayingNowView rooms={rooms} />)
  );
  for (const name of ['Join @jordan_plays', 'Join @sam', 'Join @morgan']) {
    expect(panel.getByRole('button', { name }).textContent).toBe('Join');
  }
});

test('Open on a friend row announces the same stand-in name as their profile', () => {
  const masked = friend('07', 'support_staff');
  const room: PlayingRoom = {
    spaceId: 'shared-room',
    title: 'Game night',
    friends: [{ friend: masked, hosting: false }],
    action: 'open',
    onJoin: () => undefined,
  };
  const row = renderWide(() => (
    <FriendRoomJoinView friend={masked} room={room} />
  ));
  const name = `Open space with ${moderationAlias(masked.userId)}`;
  expect(within(row).getByRole('button', { name }).textContent).toBe('Open');
});

test('Join keeps its full touch target without competing with the room and host for spare width', () => {
  const container = renderWide(() => <FriendsPlayingNowView rooms={ROOMS} />);
  expect(container.textContent).toContain('jordan_plays hosts');
  expect(container.querySelectorAll('button[data-size="md"]')).toHaveLength(
    ROOMS.length
  );
  expect(container.querySelector('.panelRule > button.flex-auto')).toBeNull();
});

// regression: playing-now-room-indent-mismatch
test('every room leads with a tile of one size, however many friends are in it', () => {
  const container = renderWide(() => <FriendsPlayingNowView rooms={ROOMS} />);
  const tiles = roomTiles(container);
  expect(tiles.map((tile) => tile.textContent)).toEqual(['F', 'Q']);
  for (const tile of tiles) expect(tile.className).toContain('size-10');
});

// regression: space-identified-by-host-avatar
test('a friend in a room wears that room tile under their name, the same paint as the room row', () => {
  const live = roomsByFriend(ROOMS);
  const status = renderWide(() => (
    <Show when={live.get(ROBIN.userId)}>
      {(entry) => (
        <FriendRoomStatusView room={entry().room} hosting={entry().hosting} />
      )}
    </Show>
  ));
  const tile = status.querySelector('[data-component="MonogramTile"]');
  expect(tile?.textContent).toBe('F');
  expect(status.textContent).toContain('In Friday chess');
  cleanup();
  const panel = renderWide(() => <FriendsPlayingNowView rooms={ROOMS} />);
  const roomTile = panel.querySelector('[data-component="MonogramTile"]');
  expect(tile?.getAttribute('data-paint')).toBe(
    roomTile?.getAttribute('data-paint') ?? 'missing'
  );
});

// regression: friends-desktop-duplicate-join
test('on a desktop the friends list column carries no Join: each live friend has one, on their row', () => {
  const live = roomsByFriend(ROOMS);
  const friends = [JORDAN, SAM, ROBIN, MORGAN];
  const container = renderWide(() => (
    <FriendsListScreenView
      status="ready"
      friends={friends}
      friendStatus={(item) => (
        <Show when={live.get(item.userId)}>
          {(entry) => (
            <FriendRoomStatusView
              room={entry().room}
              hosting={entry().hosting}
            />
          )}
        </Show>
      )}
      friendTrailing={(item) => (
        <FriendRoomJoinView friend={item} room={live.get(item.userId)?.room} />
      )}
      aside={
        <FriendRequestsAsideView
          incomingIds={[QUINN.userId]}
          outgoingCount={0}
          request={() => (
            <FriendRequestRow
              profile={QUINN}
              onOpen={() => undefined}
              onAccept={async () => undefined}
              onDecline={async () => undefined}
            />
          )}
        />
      }
      onOpenFriend={() => undefined}
      onFindFriends={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  ));
  const aside = container.querySelector('[data-component="CollectionAside"]');
  expect(aside?.textContent).toContain('@quinn');
  expect(buttonsNamed(aside ?? container, 'Join')).toBe(0);
  expect(buttonsNamed(container, 'Join')).toBe(live.size);
  const list = within(container);
  for (const name of ['Join @jordan_plays', 'Join @robin_42', 'Join @sam']) {
    expect(list.getByRole('button', { name }).textContent).toBe('Join');
  }
});

// regression: friends-list-playing-and-rest-one-list
test('the friends list puts who is playing, by room, above everyone else', () => {
  const live = roomsByFriend(ROOMS);
  const ordered = liveFriendsFirst([QUINN, ROBIN, SAM, JORDAN, MORGAN], live);
  expect(ordered.map((entry) => storedText(entry.username))).toEqual([
    'sam',
    'jordan_plays',
    'robin_42',
    'quinn',
    'morgan',
  ]);
  const container = renderWide(() => (
    <FriendsListScreenView
      status="ready"
      friends={ordered}
      playing={(item) => live.has(item.userId)}
      friendTrailing={(item) => (
        <FriendRoomJoinView friend={item} room={live.get(item.userId)?.room} />
      )}
      onOpenFriend={() => undefined}
      onFindFriends={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  ));
  const text = container.textContent ?? '';
  const playing = container.querySelector(
    '[data-testid="friends-group-playing"]'
  );
  const others = container.querySelector(
    '[data-testid="friends-group-others"]'
  );
  expect(playing?.textContent).toBe('Playing now');
  expect(others?.textContent).toBe('Everyone else');
  expect(text.indexOf('Playing now')).toBeLessThan(text.indexOf('@sam'));
  expect(text.indexOf('@robin_42')).toBeLessThan(text.indexOf('Everyone else'));
  expect(text.indexOf('Everyone else')).toBeLessThan(text.indexOf('@quinn'));
  expect(
    playing?.closest('[data-panel-place]')?.getAttribute('data-panel-place')
  ).toBe('heading');
  expect(buttonsNamed(container, 'Join')).toBe(live.size);
});

test('with nobody playing the friends list is one untitled panel', () => {
  const container = renderWide(() => (
    <FriendsListScreenView
      status="ready"
      friends={[QUINN, MORGAN]}
      playing={() => false}
      onOpenFriend={() => undefined}
      onFindFriends={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  ));
  expect(container.querySelector('[data-testid^="friends-group-"]')).toBeNull();
  expect(container.textContent).toContain('@quinn');
});

test('hosted rooms precede guest-only rooms even when guests appear first', () => {
  const friends = Array.from({ length: 5000 }, (_, i) => ({
    userId: String(i),
  }));
  const live = new Map([
    ['0', { spaceId: 'guest-only', hosting: false }],
    ['1', { spaceId: 'second', hosting: false }],
    ['2', { spaceId: 'first', hosting: true }],
    ['3', { spaceId: 'first', hosting: true }],
    ['4', { spaceId: 'second', hosting: true }],
    ['5', { spaceId: 'guest-only', hosting: false }],
  ]);
  const ordered = liveFriendsFirst(friends, live);
  expect(ordered.slice(0, 6).map((f) => f.userId)).toEqual([
    '2',
    '3',
    '4',
    '1',
    '0',
    '5',
  ]);
  expect(ordered.slice(6)).toEqual(friends.slice(6));
});

test('a long friends list checks presence once per friend and only mounts nearby rows', () => {
  const friends = Array.from({ length: 1000 }, (_, index) => ({
    ...QUINN,
    userId: String(index),
  }));
  let checks = 0;
  const container = renderWide(() => (
    <FriendsListScreenView
      status="ready"
      friends={friends}
      playing={(friend) => {
        checks++;
        return friend.userId === '999';
      }}
      onOpenFriend={() => undefined}
      onFindFriends={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  ));
  expect(
    container.querySelector('[data-testid="friends-group-playing"]')
  ).not.toBeNull();
  expect(container.querySelectorAll('[data-panel-place]').length).toBeLessThan(
    30
  );
  expect(checks).toBe(friends.length);
});

function sharedWin(friend: Friend, day: number): RecentPlay {
  return {
    userId: friend.userId,
    kind: 'won',
    gameId: 'strategy',
    at: `2026-12-${day}T09:00:00Z`,
    canInvite: true,
  };
}

test('recent activity follows live rooms, keeps one row per current friend and offers only permitted invitations', async () => {
  const invitations: string[] = [];
  const [friends, setFriends] = createSignal([JORDAN, QUINN, MORGAN, SAM]);
  const live = roomsByFriend(ROOMS);
  const container = renderWide(() => (
    <FriendsListScreenView
      status="ready"
      friends={friends()}
      playing={(friend) => friend === JORDAN}
      recent={[
        sharedWin(ROBIN, 30),
        sharedWin(JORDAN, 30),
        sharedWin(SAM, 29),
        { ...sharedWin(MORGAN, 28), kind: 'lesson', canInvite: false },
      ]}
      onPlay={async (id) => {
        invitations.push(id);
        return undefined;
      }}
      friendTrailing={(friend) => (
        <FriendRoomJoinView
          friend={friend}
          room={friend === JORDAN ? live.get(friend.userId)?.room : undefined}
        />
      )}
      onOpenFriend={() => undefined}
      onFindFriends={() => undefined}
      onRetry={() => Promise.resolve()}
    />
  ));
  const text = container.textContent ?? '';
  expect(text).toMatch(
    /Playing now.*@jordan_plays.*Join.*Recent activity.*@sam.*Won.*Dec 29.*@morgan.*lesson.*Dec 28.*Everyone else.*@quinn/
  );
  expect(text).not.toContain('@robin_42');
  expect(text.match(/@jordan_plays/g)).toHaveLength(1);
  expect(buttonsNamed(container, 'Play')).toBe(1);
  within(container).getByRole('button', { name: 'Play with @sam' }).click();
  await Promise.resolve();
  expect(invitations).toEqual([SAM.userId]);
  setFriends([JORDAN, QUINN]);
  flush();
  expect(container.textContent).not.toMatch(/Recent activity|@sam|@morgan/);
  expect(buttonsNamed(container, 'Play')).toBe(0);
});
