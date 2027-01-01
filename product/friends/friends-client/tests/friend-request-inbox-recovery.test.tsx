import { afterEach, beforeAll, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendRequestDecisionProvider } from '@product/friends-client/friend-request-decision-state';
import { FriendRequestNotificationCard } from '@product/friends-client/friend-request-notification-card';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  InboxChoiceRefused,
  inboxConnectionLost,
} from '@product/notifications-client/inbox-choice-failure';
import { NotificationsScreenView } from '@product/notifications-client/notifications-screen-view';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

beforeAll(prefetchDeferred);
afterEach(cleanup);

const REQUEST: Notification = {
  id: 'alex-request',
  sourceNamespace: 'friends',
  sourceType: 'friend-request',
  sourceId: 'request-1',
  category: 'action_required',
  title: '@alex sent a friend request',
  createdAt: '2026-01-01T00:00:00.000Z',
  priority: 10,
  actions: [
    { id: 'accept', label: 'Accept', variant: 'solid' },
    { id: 'decline', label: 'Decline', variant: 'ghost' },
  ],
  payload: { fromUsername: 'alex', fromUserId: 'alex', requestId: 'request-1' },
  deepLink: { path: '/profile/user/alex' },
  isUnread: true,
  isArchived: false,
  isDismissed: false,
  isActive: true,
};
const cardId = Handles.notificationsFriendRequestCard('alex');
const size = { width: 390, height: 844 };

function showInbox(perform: () => Promise<void>) {
  const [items, setItems] = createSignal<readonly Notification[]>([REQUEST]);
  const calls: string[] = [];
  const actions: NotificationCardActions = {
    markRead: async () => {},
    archive: async () => {},
    performAction: (id, action) => {
      calls.push(`${id} ${action}`);
      return perform();
    },
  };
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="conversation"
        viewport={size}
        collection={size}
        destination={{
          push: () => {},
          replace: () => {},
          back: () => {},
          canGoBack: () => false,
        }}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <FriendRequestDecisionProvider>
            <NotificationsScreenView
              sections={[
                { key: 'needs_you', title: 'Needs you', items: items() },
              ]}
              filter="all"
              isLoading={false}
              markingAllRead={false}
              failure={null}
              onFilterChange={() => {}}
              onMarkAllRead={() => {}}
              renderCard={(item) => (
                <FriendRequestNotificationCard
                  interaction={item}
                  actions={actions}
                />
              )}
            />
          </FriendRequestDecisionProvider>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return {
    calls,
    update: (...next: Notification[]) => {
      setItems(next);
      flush();
    },
  };
}

async function openRequest() {
  fireEvent.click(screen.getByTestId(cardId));
  return within(await screen.findByRole('dialog', { name: 'Friend request' }));
}

test('marking a card read during a decline keeps its answer locked and its eventual retry', async () => {
  const pending = Promise.withResolvers<void>();
  const inbox = showInbox(() => pending.promise);
  fireEvent.click(screen.getByTestId(`${cardId}-decline`));
  inbox.update({ ...REQUEST, isUnread: false });
  const accept = screen.getByTestId(`${cardId}-accept`);
  expect(accept).toBeDisabled();
  fireEvent.click(accept);
  pending.reject(new Error('offline'));
  expect(
    await screen.findByRole('button', { name: 'Retry decline' })
  ).toHaveFocus();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test('a read update keeps the failed decline, but a withdrawn request cannot be retried', async () => {
  const inbox = showInbox(async () => {
    throw new Error('offline');
  });
  const dialog = await openRequest();
  fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
  await dialog.findByText("Couldn't decline.");
  inbox.update({ ...REQUEST, isUnread: false });
  const retry = dialog.getByRole('button', { name: 'Retry decline' });
  expect(retry).toHaveFocus();
  inbox.update();
  expect(dialog.getByTestId(Handles.friendRequestRefusal)).toHaveTextContent(
    'no longer available'
  );
  expect(
    dialog.queryByRole('button', {
      name: /again|retry|change answer|view profile|accept|decline/i,
    })
  ).toBeNull();
  const back = dialog.getByRole('button', { name: 'Back to inbox' });
  expect(back).toHaveFocus();
  const request = within(screen.getByTestId('friend-request-dialog'));
  expect(request.getByTestId('friend-request-back-to-inbox')).toBe(back);
  fireEvent.click(retry);
  expect(inbox.calls).toEqual(['alex-request decline']);
  fireEvent.click(back);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test.each([
  ['a different request', { sourceId: 'request-2' }],
  [
    'a different sender',
    { payload: { ...REQUEST.payload, fromUserId: 'sam' } },
  ],
  ['an expired request', { isActive: false }],
  ['a dismissed request', { isDismissed: true }],
  ['no published answers', { actions: [] }],
] as const)(
  '%s behind the same notification cannot inherit a pending decline',
  async (_, change) => {
    const late = Promise.withResolvers<void>();
    const inbox = showInbox(() => late.promise);
    const dialog = await openRequest();
    fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
    inbox.update({ ...REQUEST, ...change });
    late.reject(new Error('late refusal'));
    const message = await dialog.findByTestId(Handles.friendRequestRefusal);
    expect(message).toHaveTextContent('no longer available');
    expect(dialog.getByRole('button', { name: 'Back to inbox' })).toHaveFocus();
    expect(
      dialog.queryByRole('button', { name: /Retry|Accept|Decline/ })
    ).toBeNull();
    expect(inbox.calls).toEqual(['alex-request decline']);
  }
);

test('withdrawing just Decline never promotes Accept until the player changes their answer', async () => {
  const inbox = showInbox(async () => {
    throw new Error('offline');
  });
  const dialog = await openRequest();
  fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
  await dialog.findByText("Couldn't decline.");
  inbox.update({
    ...REQUEST,
    actions: REQUEST.actions.filter((action) => action.id === 'accept'),
  });
  expect(
    dialog.queryByRole('button', { name: /retry|again|^accept$/i })
  ).toBeNull();
  expect(dialog.getByRole('button', { name: 'Change answer' })).toHaveFocus();
  expect(dialog.getByTestId(Handles.friendRequestRefusal)).toHaveTextContent(
    'no longer'
  );
  fireEvent.click(dialog.getByRole('button', { name: 'Change answer' }));
  expect(dialog.getByRole('button', { name: 'Accept' })).toBeEnabled();
  expect(dialog.queryByRole('button', { name: 'Decline' })).toBeNull();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test.each([
  'NOTIFICATIONS_NOT_FOUND',
  'NOTIFICATIONS_UNKNOWN_ACTION',
  'FRIENDS_NOT_FOUND',
  'FRIENDS_FORBIDDEN',
])(
  '%s leaves a safe exit without a retry or a private refusal reason',
  async (code) => {
    const inbox = showInbox(async () => {
      throw new InboxChoiceRefused(code, 'private reason');
    });
    const dialog = await openRequest();
    fireEvent.click(dialog.getByRole('button', { name: 'Accept' }));
    const message = await dialog.findByTestId(Handles.friendRequestRefusal);
    expect(message).toHaveTextContent('no longer available');
    expect(message).not.toHaveTextContent('private reason');
    expect(
      dialog.queryByRole('button', {
        name: /again|retry|change answer|view profile/i,
      })
    ).toBeNull();
    expect(dialog.getByRole('button', { name: 'Close' })).toBeEnabled();
    expect(inbox.calls).toEqual(['alex-request accept']);
  }
);

test('an offline decline on the card opens only the intended retry and never resubmits on Cancel', async () => {
  const inbox = showInbox(async () => {
    throw inboxConnectionLost(new Error('offline'));
  });
  const decline = screen.getByTestId(`${cardId}-decline`);
  decline.focus();
  fireEvent.click(decline);
  const dialog = within(
    await screen.findByRole('dialog', { name: 'Friend request' })
  );
  const retry = dialog.getByRole('button', { name: 'Retry decline' });
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute('data-face', 'primary');
  expect(dialog.getByTestId(Handles.friendRequestRefusal)).toHaveTextContent(
    "Couldn't decline"
  );
  expect(dialog.getByTestId(Handles.friendRequestRefusal)).toHaveTextContent(
    'needs a connection'
  );
  expect(
    dialog.queryByRole('button', {
      name: /^(Accept|Decline|View profile|Try again)$/,
    })
  ).toBeNull();
  expect(screen.queryByTestId('toast')).toBeNull();
  fireEvent.click(screen.getByTestId(`${cardId}-accept`));
  expect(inbox.calls).toEqual(['alex-request decline']);
  fireEvent.click(retry);
  await dialog.findByTestId(Handles.friendRequestRefusal);
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(decline).toHaveFocus();
  expect(inbox.calls).toEqual(['alex-request decline', 'alex-request decline']);
});
