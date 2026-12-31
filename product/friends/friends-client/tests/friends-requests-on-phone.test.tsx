import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { FriendRequestsAsideView } from '@product/friends-client/friend-requests-aside';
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

function renderRequests(
  viewport: typeof PHONE,
  askers: () => readonly string[],
  outgoing: () => number = () => 0
) {
  const harness = createHarnessClock();
  const request = (id: string) => (
    <Observation testId={`asker-${id}`}>{id}</Observation>
  );
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={viewport} destination={router}>
        <TaskSession collection={viewport}>
          {viewport === PHONE ? (
            <FriendRequestsEntryView incomingIds={askers()} request={request} />
          ) : (
            <FriendRequestsAsideView
              incomingIds={askers()}
              outgoingCount={outgoing()}
              request={request}
            />
          )}
        </TaskSession>
      </TaskContext>
    </ClockProvider>
  ));
  if (viewport === PHONE)
    fireEvent.click(screen.getByRole('button', { name: /Friend requests/ }));
}

test('the desktop count includes pending outgoing requests without claiming delivery', () => {
  const [count, setCount] = createSignal(1);
  renderRequests(DESKTOP, () => [], count);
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
  const ids = Array.from({ length: 9 }, (_, i) => String(i + 1));
  renderRequests(size, () => ids);
  expect(screen.getAllByTestId(/^asker-/)).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: /Show more requests/ }));
  expect(screen.getAllByTestId(/^asker-/)).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: /Show more requests/ }));
  expect(
    screen.getAllByTestId(/^asker-/).map((row) => row.textContent)
  ).toEqual(ids);
  expect(
    screen.queryByRole('button', { name: /Show more requests/ })
  ).toBeNull();
});

test('a new request does not reopen the sheet after the last one was answered', () => {
  const [ids, setIds] = createSignal(['quinn']);
  renderRequests(PHONE, ids);
  expect(screen.getByTestId('asker-quinn')).toBeTruthy();
  setIds([]);
  flush();
  setIds(['dana_r']);
  flush();
  expect(screen.queryByTestId('asker-dana_r')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Friend requests/ }));
  expect(screen.getByTestId('asker-dana_r')).toBeTruthy();
});

function renderFriends(size: { width: number; height: number }): HTMLElement {
  const harness = createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={size} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <TaskSession collection={size}>
            <FriendsListScreenView
              status="ready"
              friends={[
                {
                  userId: 'casey',
                  username: markWritten('username', 'casey'),
                  avatarConfig: null,
                  friendsSince: '2024-01-01T00:00:00.000Z',
                },
              ]}
              aside={<Observation testId="requests-column">column</Observation>}
              requests={
                <FriendRequestsEntryView
                  incomingIds={ASKERS}
                  request={(id) => (
                    <Observation testId={`asker-${id}`}>{id}</Observation>
                  )}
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
  return container;
}

// regression: friends-phone-hides-friend-requests
test('a phone tops the friends list with a Friend requests entry and count', () => {
  const container = renderFriends(PHONE);
  const controls = container.querySelector(
    '[data-component="CollectionControls"]'
  );
  const entry = screen.getByRole('button', { name: /Friend requests/ });
  expect(controls?.contains(entry)).toBe(true);
  expect(entry.textContent).toContain(String(ASKERS.length));
  expect(screen.queryByTestId('requests-column')).toBe(null);
  expect(screen.queryByTestId('asker-quinn')).toBe(null);
  fireEvent.click(entry);
  expect(screen.getByTestId('asker-quinn')).toBeTruthy();
  expect(screen.getByTestId('asker-dana_r')).toBeTruthy();
});

test('a desktop lists them in the column instead, never twice', () => {
  renderFriends(DESKTOP);
  expect(screen.getByTestId('requests-column')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Friend requests/ })).toBe(null);
});
