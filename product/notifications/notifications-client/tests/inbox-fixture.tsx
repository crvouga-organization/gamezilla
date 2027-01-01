import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import type { Notification } from '@product/notifications-shared/notification';
import type { JSX } from '@solidjs/web';

export const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const STILL = {
  clock: { now: () => Date.parse('2023-11-14T22:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };
export const CARD = 'card-request';

export const REQUEST: Notification = {
  id: 'request',
  sourceNamespace: 'friends',
  sourceType: 'friend-request',
  sourceId: 'request',
  category: 'action_required',
  title: '@jordan sent you a friend request',
  createdAt: '2023-11-14T21:35:00.000Z',
  priority: 0,
  actions: [
    { id: 'accept', label: 'Accept', variant: 'solid' },
    { id: 'decline', label: 'Decline', variant: 'ghost' },
  ],
  payload: {},
  isUnread: true,
  isArchived: false,
  isDismissed: false,
  isActive: true,
};

export function mount(
  size: { width: number; height: number },
  ui: () => JSX.Element,
  destination: AppRouter = router
): HTMLElement {
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext viewport={size} destination={destination} collection={size}>
        <ModerationProvider rules={shippedModerationRules()}>
          {ui()}
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}
