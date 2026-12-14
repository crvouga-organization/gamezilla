import { afterEach, expect, test } from 'bun:test';
import { FriendRequestsEntryView } from '@libs/friends-client-ts/friend-requests-entry';
import { FriendsListScreenView } from '@libs/friends-client-ts/friends-list-screen-view';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { markWritten } from '@libs/moderation-shared-ts/user-written';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import type { AppRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { TaskContext, TaskSession } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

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

function renderFriends(size: { width: number; height: number }): HTMLElement {
  const harness = createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={size} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <TaskSession scope="content" collection={size}>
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
              onRetry={() => undefined}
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
