import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AcceptDeclinePills } from '@product/friends-client/friend-action-pill-buttons';
import { FriendRequestFeedbackView } from '@product/friends-client/friend-request-feedback-view';
import { Handles } from '@product/test-ids-shared/handles';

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
