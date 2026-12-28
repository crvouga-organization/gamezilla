import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { AcceptDeclinePills } from '@product/friends-client/friend-action-pill-buttons';
import { FriendRequestDecisionModal } from '@product/friends-client/friend-request-decision-modal';
import { FriendRequestNotificationCard } from '@product/friends-client/friend-request-notification-card';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { moderationAlias } from '@product/moderation-shared/alias';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { InboxChoiceRefused } from '@product/notifications-client/inbox-choice-failure';
import type { Notification } from '@product/notifications-shared/notification';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);
const REQUEST: Notification = {
  id: 'request-alex',
  sourceNamespace: 'friends',
  sourceType: 'friend-request',
  sourceId: 'alex',
  category: 'action_required',
  title: 'Alex sent a friend request',
  createdAt: '2026-01-01T00:00:00.000Z',
  priority: 0,
  actions: [
    { id: 'accept', label: 'Accept', variant: 'solid' },
    { id: 'decline', label: 'Decline', variant: 'ghost' },
  ],
  payload: {},
  deepLink: { path: '/profile/user/alex' },
  isUnread: true,
  isArchived: false,
  isDismissed: false,
  isActive: true,
};
const router = {
  push: () => {},
  replace: () => {},
  back: () => {},
  canGoBack: () => false,
};

test('inbox answers identify the sender using the same moderated name as the card', () => {
  const harness = createHarnessClock();
  const fromUserId = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
  const alias = moderationAlias(fromUserId);
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 480 }}
        destination={router}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <FriendRequestNotificationCard
            interaction={{
              ...REQUEST,
              title: '@support_staff sent a friend request',
              payload: { fromUserId, fromUsername: 'support_staff' },
            }}
            actions={{
              performAction: async () => {},
              markRead: async () => {},
              archive: async () => {},
            }}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  for (const action of ['Accept', 'Decline']) {
    const button = screen.getByRole('button', {
      name: `${action} friend request from ${alias}`,
    });
    expect(button.textContent).toBe(action);
  }
});

function renderAnswers(
  kind: 'pills' | 'modal',
  perform: (answer: string) => Promise<void>,
  interaction: Notification = REQUEST
) {
  let closes = 0;
  let navigations = 0;
  const trackedRouter = {
    ...router,
    push: () => {
      navigations += 1;
    },
  };
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 480 }}
        destination={trackedRouter}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <TaskSession scope="conversation">
            {kind === 'pills' ? (
              <AcceptDeclinePills
                onAccept={() => perform('accept')}
                onDecline={() => perform('decline')}
              />
            ) : (
              <FriendRequestDecisionModal
                visible
                interaction={interaction}
                actions={{
                  performAction: (_id, action) => perform(action),
                  markRead: async () => {},
                  archive: async () => {},
                }}
                onClose={() => {
                  closes += 1;
                }}
              />
            )}
          </TaskSession>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { closes: () => closes, navigations: () => navigations };
}

for (const kind of ['pills', 'modal'] as const) {
  for (const first of ['Accept', 'Decline'] as const) {
    // regression: friend-request-conflicting-answers
    test(`${kind}: ${first} excludes the opposite answer until failure, then allows another choice`, async () => {
      const pending = Promise.withResolvers<void>();
      const calls: string[] = [];
      renderAnswers(kind, async (answer) => {
        calls.push(answer);
        await pending.promise;
      });
      const opposite = first === 'Accept' ? 'Decline' : 'Accept';
      fireEvent.click(screen.getByRole('button', { name: first }));
      const other = screen.getByRole('button', { name: opposite });
      expect(other).toBeDisabled();
      fireEvent.click(other);
      expect(calls).toEqual([first.toLowerCase()]);
      pending.reject(new Error('Connection unavailable'));
      await waitFor(() => expect(other.hasAttribute('disabled')).toBe(false));
      const told = (
        kind === 'pills'
          ? await screen.findByTestId('toast')
          : await screen.findByText(`Couldn't ${first.toLowerCase()}`)
      ).textContent;
      expect(told).toContain(`Couldn't ${first.toLowerCase()}`);
      expect(told).not.toContain('Connection unavailable');
      fireEvent.click(other);
      expect(calls).toEqual([first.toLowerCase(), opposite.toLowerCase()]);
    });
  }
}

for (const answer of ['Accept', 'Decline']) {
  test(`modal: ${answer} prevents leaving for a second decision while pending`, async () => {
    // regression: friend-request-pending-navigation
    const pending = Promise.withResolvers<void>();
    const probe = renderAnswers('modal', () => pending.promise);
    fireEvent.click(screen.getByRole('button', { name: answer }));
    const viewProfile = screen.getByRole('button', { name: 'View profile' });
    expect(viewProfile).toBeDisabled();
    fireEvent.click(viewProfile);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(probe.navigations()).toBe(0);
    expect(probe.closes()).toBe(0);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    pending.reject(new Error('Connection unavailable'));
    await waitFor(() =>
      expect(viewProfile.hasAttribute('disabled')).toBe(false)
    );
    fireEvent.click(viewProfile);
    expect(probe.navigations()).toBe(1);
    expect(probe.closes()).toBe(1);
  });
}

test('a request without a profile link offers only the available decisions', () => {
  const { deepLink: _link, ...request } = REQUEST;
  renderAnswers('modal', async () => undefined, request);
  expect(screen.queryByRole('button', { name: 'View profile' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
});

test('the modal respects a disabled published answer', () => {
  renderAnswers('modal', async () => undefined, {
    ...REQUEST,
    actions: REQUEST.actions.map((action) => ({
      ...action,
      disabled: action.id === 'accept',
    })),
  });
  expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
});

test('a failed decline offers retry inside the dialog without covering the choices', async () => {
  const calls: string[] = [];
  const retry = Promise.withResolvers<void>();
  const probe = renderAnswers('modal', async (answer) => {
    calls.push(answer);
    if (calls.length === 1) throw new Error('offline');
    await retry.promise;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
  const again = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByRole('dialog').contains(again)).toBe(true);
  for (const name of ['Accept', 'Decline', 'View profile']) {
    expect(screen.getByRole('button', { name })).toBeEnabled();
  }
  fireEvent.click(again);
  expect(calls).toEqual(['decline', 'decline']);
  expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'View profile' })).toBeDisabled();
  retry.resolve();
  await waitFor(() => expect(probe.closes()).toBe(1));
});

// regression: gone-friend-request-offers-retry
test('a request from a deleted account says so and offers no answer that cannot succeed', async () => {
  const calls: string[] = [];
  const probe = renderAnswers('modal', async (answer) => {
    calls.push(answer);
    throw new InboxChoiceRefused('account_deleted', 'raw');
  });
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  const told = await screen.findByTestId(Handles.friendRequestRefusal);
  expect(told).toHaveTextContent(
    'This request is no longer available because the account was deleted.'
  );
  expect(screen.getByRole('dialog').contains(told)).toBe(true);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled();
  expect(calls).toEqual(['accept']);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(probe.closes()).toBe(1);
});
