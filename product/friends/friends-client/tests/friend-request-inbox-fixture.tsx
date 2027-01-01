import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FriendRequestDecisionProvider } from '@product/friends-client/friend-request-decision-state';
import { FriendRequestNotificationCard } from '@product/friends-client/friend-request-notification-card';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { NotificationsScreenView } from '@product/notifications-client/notifications-screen-view';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import { createSignal, flush } from 'solid-js';

export const REQUEST: Notification = {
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
export const cardId = Handles.notificationsFriendRequestCard('alex');
const router = {
  push: () => {},
  replace: () => {},
  back: () => {},
  canGoBack: () => false,
};

function inboxSize() {
  const [width, setWidth] = createSignal(390);
  const size = {
    get width() {
      return width();
    },
    height: 844,
  };
  return {
    size,
    resize(to: number) {
      setWidth(to);
      flush();
    },
  };
}

function recordingActions(perform: () => Promise<void>) {
  const calls: string[] = [];
  const actions: NotificationCardActions = {
    markRead: async () => {},
    archive: async () => {},
    performAction: (id, action) => {
      calls.push(`${id} ${action}`);
      return perform();
    },
  };
  return { calls, actions };
}

export function showInbox(
  perform: () => Promise<void>,
  harness = createHarnessClock()
) {
  const [items, setItems] = createSignal<readonly Notification[]>([REQUEST]);
  const { size, resize } = inboxSize();
  const { calls, actions } = recordingActions(perform);
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="conversation"
        viewport={size}
        collection={size}
        destination={router}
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
    resize,
    advance: (ms: number) => {
      harness.clock.advance(ms);
      flush();
    },
    update: (...next: Notification[]) => {
      setItems(next);
      flush();
    },
  };
}
