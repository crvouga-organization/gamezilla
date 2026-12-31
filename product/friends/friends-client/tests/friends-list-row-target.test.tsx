import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendsListScreenView } from '@product/friends-client/friends-list-screen-view';
import { FriendRoomJoinView } from '@product/friends-client/friends-playing-now';
import type { Friend } from '@product/friends-shared/friends-types';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import { FriendLiveSpaceStatusView } from '@product/spaces-client/friend-live-space';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';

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

const HOSTING = friend('02', 'jordan_plays');
const IDLE = friend('03', 'morgan');

function renderList(
  onOpenFriend: (friend: Friend) => void = () => undefined
): HTMLElement {
  const harness = createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 844 }}
        destination={router}
        collection={{ width: 390, height: 844 }}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <FriendsListScreenView
            status="ready"
            friends={[HOSTING, IDLE]}
            friendStatus={(item) =>
              item === HOSTING ? (
                <FriendLiveSpaceStatusView hosting />
              ) : undefined
            }
            friendTrailing={(item) =>
              item === HOSTING ? (
                <FriendRoomJoinView
                  friend={item}
                  room={{
                    spaceId: 'host-space',
                    title: null,
                    friends: [{ friend: item, hosting: true }],
                    action: 'join',
                    onJoin: () => undefined,
                  }}
                />
              ) : undefined
            }
            onOpenFriend={onOpenFriend}
            onFindFriends={() => undefined}
            onRetry={() => Promise.resolve()}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}

function rowEnd(container: HTMLElement, username: string) {
  const press = container.querySelector(
    `[data-testid="${Handles.friendsListRow(username)}"]`
  );
  const row = press?.closest('[data-component="MenuRow"]');
  if (press === null || row === null || row === undefined)
    throw new Error(`no row ${username}`);
  const outside = (el: Element): boolean => !press.contains(el);
  return {
    buttons: [...row.querySelectorAll('button')].filter(outside).length,
    chevrons: row.querySelectorAll('.panelRule > [data-component="Icon"]')
      .length,
  };
}

// regression: friends-row-join-beside-chevron
test('a friend in a live space stops in Join alone, with no chevron beside it', () => {
  const container = renderList();
  expect(
    screen.getByTestId(Handles.friendsListRow(storedText(HOSTING.username)))
  ).toHaveAttribute('href', `/profile/user/${HOSTING.userId}`);
  expect(rowEnd(container, storedText(HOSTING.username))).toEqual({
    buttons: 1,
    chevrons: 0,
  });
  const join = container.querySelector(
    `[data-testid="${Handles.friendLiveSpace(HOSTING.userId)}"]`
  );
  expect(join?.getAttribute('aria-label')).toBe('Join @jordan_plays');
});

test('a friend with nothing to join ends in the chevron', () => {
  const container = renderList();
  expect(rowEnd(container, storedText(IDLE.username))).toEqual({
    buttons: 0,
    chevrons: 1,
  });
});

// regression: friends-row-bare-name-tall
test('a row with only a name keeps a compact face, not one sized for two lines', () => {
  const container = renderList();
  const face = container
    .querySelector(
      `[data-testid="${Handles.friendsListRow(storedText(IDLE.username))}"]`
    )
    ?.querySelector<HTMLElement>('[data-component="Avatar"]');
  expect(face?.style.width).toBe('40px');
});

test('pressing a row with Join beside it opens that friend, not nothing', () => {
  const opened: string[] = [];
  const container = renderList((friend) => opened.push(friend.userId));
  container
    .querySelector<HTMLElement>(
      `[data-testid="${Handles.friendsListRow(storedText(HOSTING.username))}"]`
    )
    ?.click();
  expect(opened).toEqual([HOSTING.userId]);
});
