import { afterEach, expect, test } from 'bun:test';
import { AcceptDeclinePills } from '@libs/friends-client-ts/friend-action-pill-buttons';
import { FriendRequestFeedbackView } from '@libs/friends-client-ts/friend-request-feedback-view';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('a request cooldown asks the sender to wait without implying a decline', () => {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content">
        <FriendRequestFeedbackView
          outcome={{ status: 'rejected', code: 'FRIENDS_COOLDOWN' }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.getByTestId(Handles.friendRequestRefusal)).toHaveTextContent(
    'Please wait before sending another friend request.'
  );
});

// regression: friend-request-answer-words-differ
test('a request row answers with Accept and Decline, never Confirm or Delete', () => {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <AcceptDeclinePills
          compact
          onAccept={() => Promise.resolve()}
          onDecline={() => Promise.resolve()}
          acceptTestID="accept"
          declineTestID="decline"
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.getByTestId('accept').textContent).toContain('Accept');
  expect(screen.getByTestId('decline').textContent).toContain('Decline');
  expect(screen.queryByText('Confirm')).toBeNull();
  expect(screen.queryByText('Delete')).toBeNull();
});
