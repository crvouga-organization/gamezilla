import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import {
  FriendRequestRow,
  FriendRequestsAsideView,
} from '@product/friends-client/friend-requests-aside';
import { FriendRequestsEntryView } from '@product/friends-client/friend-requests-entry';
import { FriendsListScreenView } from '@product/friends-client/friends-list-screen-view';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const ASKERS = ['quinn', 'dana_r'];
const CASEY = {
  userId: 'casey',
  username: markWritten('username', 'casey'),
  avatarConfig: null,
  friendsSince: '2024-01-01T00:00:00.000Z',
};

function renderFriends(
  size: typeof PHONE,
  incoming: readonly string[] = ASKERS,
  outgoing: () => number = () => 0
) {
  const harness = createHarnessClock();
  const [askers, setAskers] = createSignal(incoming);
  const answers: string[] = [];
  const opened: string[] = [];
  const answer = async (id: string, action: 'accept' | 'decline') => {
    answers.push(`${action} ${id}`);
    setAskers((ids) => ids.filter((asker) => asker !== id));
  };
  const request = (id: string) => (
    <FriendRequestRow
      profile={{
        userId: id,
        username: markWritten('username', id),
        avatarConfig: null,
      }}
      onOpen={() => opened.push(id)}
      onAccept={() => answer(id, 'accept')}
      onDecline={() => answer(id, 'decline')}
    />
  );
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={size} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <TaskSession collection={size}>
            <FriendsListScreenView
              status="ready"
              friends={[CASEY]}
              aside={
                <FriendRequestsAsideView
                  incomingIds={askers()}
                  outgoingCount={outgoing()}
                  request={request}
                />
              }
              requests={
                <FriendRequestsEntryView
                  incomingIds={askers()}
                  outgoingCount={outgoing()}
                  request={request}
                />
              }
              onOpenFriend={() => undefined}
              onFindFriends={() => undefined}
              onRetry={() => Promise.resolve()}
            />
          </TaskSession>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { container, answers, opened, setAskers };
}

function phoneEntry() {
  return screen.getByRole('button', { name: /Friend requests/ });
}

test('a pending outgoing request is visible without an incoming badge or delivery claim', () => {
  const [count, setCount] = createSignal(1);
  renderFriends(PHONE, [], count);
  expect(phoneEntry()).toHaveTextContent('1 outgoing request is pending.');
  expect(screen.queryByText('None')).toBeNull();
  expect(screen.queryByTestId('friend-requests-count')).toBeNull();
  expect(screen.queryByText('Request sent')).toBeNull();
  setCount(0);
  flush();
  expect(screen.getByText('None')).toBeVisible();
});

test.each([PHONE, DESKTOP])('the first new person receives focus after each request page at %p', (size) => {
  const ids = Array.from({ length: 9 }, (_, i) => `player_${i + 1}`);
  renderFriends(size, ids);
  if (size === PHONE) fireEvent.click(phoneEntry());
  for (const [first, total] of [[5, 8], [9, 9]] as const) {
    const more = screen.getByRole('button', { name: /Show more requests/ });
    more.focus();
    fireEvent.click(more);
    flush();
    expect(document.activeElement).toBe(screen.getByText(`@player_${first}`).closest('a'));
    expect(screen.getByText(`${total} requests shown`)).toHaveAttribute('aria-live', 'polite');
  }
});

test('the desktop count includes pending outgoing requests without claiming delivery', () => {
  const [count, setCount] = createSignal(1);
  renderFriends(DESKTOP, [], count);
  expect(screen.getByText('1 outgoing request is pending.')).toBeVisible();
  expect(screen.getByText('Nobody is waiting on you')).toBeVisible();
  setCount(2);
  flush();
  expect(screen.getByText('2 outgoing requests are pending.')).toBeVisible();
  setCount(0);
  flush();
  expect(screen.queryByText(/outgoing requests?/)).toBeNull();
});

test.each([PHONE, DESKTOP])('older requests remain reachable at %p', (size) => {
  const ids = Array.from({ length: 9 }, (_, i) => `player_${i + 1}`);
  renderFriends(size, ids);
  expect(screen.getByText('9')).toBeVisible();
  if (size === PHONE) fireEvent.click(phoneEntry());
  expect(screen.getAllByText('Asked you')).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: /Show more requests/ }));
  expect(screen.getAllByText('Asked you')).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: /Show more requests/ }));
  expect(
    screen.getAllByText(/^@player_/).map((row) => row.textContent)
  ).toEqual(ids.map((id) => `@${id}`));
  expect(
    screen.queryByRole('button', { name: /Show more requests/ })
  ).toBeNull();
  expect(
    screen.getByRole('button', {
      name: 'Decline friend request from @player_9',
    })
  ).toBeVisible();
});

test('a new request does not reopen the sheet after the last one was answered', () => {
  const { setAskers } = renderFriends(PHONE, ['quinn']);
  fireEvent.click(phoneEntry());
  expect(screen.getByText('@quinn')).toBeVisible();
  setAskers([]);
  flush();
  setAskers(['dana_r']);
  flush();
  expect(screen.queryByText('@dana_r')).toBeNull();
  fireEvent.click(phoneEntry());
  expect(screen.getByText('@dana_r')).toBeVisible();
});

// regression: friends-phone-hides-friend-requests
test.each([PHONE, DESKTOP])(
  'Friends counts every incoming request and offers both answers once at %p',
  (size) => {
    const { container, answers, opened } = renderFriends(size, ASKERS, () => 3);
    if (size === PHONE) {
      const controls = container.querySelector(
        '[data-component="CollectionControls"]'
      );
      const entry = phoneEntry();
      expect(controls?.contains(entry)).toBe(true);
      expect(entry).toHaveTextContent('2');
      expect(screen.queryByRole('complementary')).toBeNull();
      expect(screen.queryByText('@quinn')).toBeNull();
      fireEvent.click(entry);
    } else {
      expect(
        screen.queryByRole('button', { name: /Friend requests/ })
      ).toBeNull();
      expect(
        screen.getByRole('heading', { name: /Friend requests/ })
      ).toHaveTextContent('2');
      expect(screen.getByRole('complementary')).toHaveTextContent('@quinn');
    }
    for (const id of ASKERS) {
      expect(screen.getByText(`@${id}`)).toBeVisible();
      for (const label of ['Accept', 'Decline']) {
        expect(
          screen.getByRole('button', {
            name: `${label} friend request from @${id}`,
          })
        ).toBeEnabled();
      }
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept friend request from @quinn' })
    );
    expect(screen.queryByText('@quinn')).toBeNull();
    expect(screen.getByText('1')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Decline friend request from @dana_r',
      })
    );
    expect(answers).toEqual(['accept quinn', 'decline dana_r']);
    expect(opened).toEqual([]);
    expect(screen.queryByText('@dana_r')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);

test('resizing Friends switches between the request sheet and the desktop column without duplicating rows', () => {
  const [width, setWidth] = createSignal(PHONE.width);
  const { opened } = renderFriends({
    get width() {
      return width();
    },
    height: PHONE.height,
  });
  fireEvent.click(phoneEntry());
  expect(screen.getByRole('dialog')).toHaveTextContent('@quinn');
  setWidth(DESKTOP.width);
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('complementary')).toHaveTextContent('@quinn');
  expect(screen.getAllByText('@quinn')).toHaveLength(1);
  setWidth(PHONE.width);
  flush();
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(screen.queryByText('@quinn')).toBeNull();
  fireEvent.click(phoneEntry());
  fireEvent.click(screen.getByText('@quinn'));
  expect(opened).toEqual(['quinn']);
});
