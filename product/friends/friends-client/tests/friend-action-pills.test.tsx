import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendActionPillsForStatus } from '@product/friends-client/friend-action-pills-by-status';
import type { FriendshipStatus } from '@product/friends-shared/friends-types';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const USERNAME = 'jordy';
const done = (): Promise<void> => Promise.resolve();

function renderPills(status: FriendshipStatus, compact: boolean): void {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content">
        <FriendActionPillsForStatus
          status={status}
          mutations={{
            addFriend: done,
            confirmRequest: done,
            deleteRequest: done,
            cancelRequest: done,
            unblock: done,
          }}
          addFailureCode={() => null}
          username={USERNAME}
          displayName="@jordy"
          compact={compact}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

// regression: search-row-actions-mismatched
test('a row with a request out ends in Cancel request, the same pill as Add friend', () => {
  renderPills('pending_outgoing', true);
  const cancel = screen.getByTestId(Handles.friendCancel(USERNAME));
  expect(cancel.textContent).toContain('Cancel request');
  expect(cancel.getAttribute('data-size')).toBe('sm');
  expect(cancel.getAttribute('data-face')).toBe('neutral-outline');
  expect(cancel).toHaveAccessibleName('Cancel request to @jordy');
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

test('on a profile an unconfirmed request says Request pending over Cancel request', () => {
  renderPills('pending_outgoing', false);
  expect(screen.getByText('Request pending')).toBeTruthy();
  expect(screen.queryByText('Request sent')).toBeNull();
  const cancel = screen.getByTestId(Handles.friendCancel(USERNAME));
  expect(cancel.textContent).toContain('Cancel request');
});

test('a row ends in the small secondary pill for its main action', () => {
  renderPills('none', true);
  const add = screen.getByTestId(Handles.friendAdd(USERNAME));
  expect(add.textContent).toContain('Add friend');
  expect(add.getAttribute('data-size')).toBe('sm');
  expect(add.getAttribute('data-face')).toBe('neutral-outline');
  expect(add).toHaveAccessibleName('Add friend (@jordy)');
});

test('on a profile the main action keeps its full-size solid pill', () => {
  renderPills('none', false);
  const add = screen.getByTestId(Handles.friendAdd(USERNAME));
  expect(add.getAttribute('data-size')).toBe('md');
  expect(add.getAttribute('data-face')).toBe('primary');
  expect(add).toHaveAccessibleName('Add friend');
});

test('request answers in a list identify the person just as the inbox does', () => {
  renderPills('pending_incoming', true);
  for (const answer of ['Accept', 'Decline']) {
    expect(
      screen.getByRole('button', {
        name: `${answer} friend request from @jordy`,
      })
    ).toHaveTextContent(answer);
  }
});
