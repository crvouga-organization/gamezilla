import {
  advanceStoryTime,
  outlastLoadingDelay,
} from '@platform/ui-semantic-client/testing/examples';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import {
  InboxChoiceRefused,
  inboxConnectionLost,
} from '@product/notifications-client/inbox-choice-failure';
import { NotificationsScreenView } from '@product/notifications-client/notifications-screen-view';
import {
  storyCardActions,
  storyDefaultCard,
  storyNotification,
  storySections,
} from '@product/notifications-client/notifications-story.example';
import { InboxAnswerUnconfirmed } from '@product/notifications-client/use-notifications-actions';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { serializeDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FriendAcceptedNotificationCard } from './friend-accepted-notification-card';
import { FriendRequestDecisionProvider } from './friend-request-decision-state';
import { FriendRequestNotificationCard } from './friend-request-notification-card';

const AVERY_ID = '5a1e0000-0000-4000-8000-000000000001';
const ROBIN_ID = '5a1e0000-0000-4000-8000-000000000004';

const REQUEST = storyNotification({
  id: 'c7a2e410-0000-4000-8000-000000000001',
  sourceNamespace: 'friends',
  sourceType: 'friend-request',
  category: 'action_required',
  title: '@avery sent you a friend request',
  avatar: {
    fallbackLabel: '@avery',
    avatarConfig: serializeDefaultAvatarConfig(AVERY_ID),
  },
  isUnread: true,
  payload: { fromUserId: AVERY_ID, fromUsername: 'avery' },
  actions: [
    { id: 'accept', label: 'Accept', variant: 'solid' },
    { id: 'decline', label: 'Decline', variant: 'ghost' },
  ],
  deepLink: { path: '/profile/user/[userId]', params: { userId: AVERY_ID } },
});

const ACCEPTED = storyNotification({
  id: 'c7a2e410-0000-4000-8000-000000000002',
  sourceNamespace: 'friends',
  sourceType: 'friend-request-accepted',
  title: '@robin_42 accepted your friend request',
  avatar: {
    fallbackLabel: '@robin_42',
    avatarConfig: serializeDefaultAvatarConfig(ROBIN_ID),
  },
  createdAt: '2023-11-13T19:00:00.000Z',
  payload: { toUserId: ROBIN_ID, toUsername: 'robin_42' },
  deepLink: { path: '/profile/user/[userId]', params: { userId: ROBIN_ID } },
});

const ACTIONS = storyCardActions();
const defaultCard = storyDefaultCard(ACTIONS);

function renderCard(
  interaction: Notification,
  actions: NotificationCardActions
): JSX.Element {
  if (interaction.sourceType === 'friend-request') {
    return (
      <FriendRequestNotificationCard
        interaction={interaction}
        actions={actions}
      />
    );
  }
  if (interaction.sourceType === 'friend-request-accepted') {
    return (
      <FriendAcceptedNotificationCard
        interaction={interaction}
        actions={actions}
      />
    );
  }
  return defaultCard(interaction);
}

const SECTIONS = storySections([
  ['Today', [REQUEST]],
  ['Yesterday', [ACCEPTED]],
]);

const meta = {
  id: 'screens-notifications-friends',
  title: 'Screens/Notifications/Friend notifications',
  component: FriendRequestNotificationCard,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: { exclude: ['interaction', 'actions'] },
  },
  args: { interaction: REQUEST, actions: ACTIONS },
  render: (args) => (
    <FriendRequestDecisionProvider>
      <NotificationsScreenView
        sections={SECTIONS}
        isLoading={false}
        filter="all"
        failure={null}
        markingAllRead={false}
        renderCard={(interaction) => renderCard(interaction, args.actions)}
        onFilterChange={fn()}
        onMarkAllRead={fn()}
      />
    </FriendRequestDecisionProvider>
  ),
} satisfies Meta<typeof FriendRequestNotificationCard>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A friend request answered on its card with Accept and Decline, and an
 * accepted request (opens the profile).
 */
export const FriendCards: Story = {};

/** Accept on the card answers the request without leaving the inbox. */
export const AcceptInPlace: Story = {
  args: { actions: storyCardActions() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(await canvas.findByTestId(`${card}-accept`));
    await expect(args.actions.performAction).toHaveBeenCalledWith(
      REQUEST.id,
      'accept'
    );
  },
};

/**
 * Pressing a friend request's words opens it with the sender's picture,
 * the same two answers and a way to their profile.
 */
export const FriendRequestDecision: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.notificationsFriendRequestCard('avery'))
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText('Friend request')).toBeVisible();
    await expect(ACTIONS.markRead).toHaveBeenCalledWith(REQUEST.id);
  },
};

/** A pending answer keeps an announced, focusable return path while it settles. */
export const AnswerPending: Story = {
  args: {
    actions: {
      ...storyCardActions(),
      performAction: fn(() => new Promise<void>(() => {})),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.notificationsFriendRequestCard('avery'))
    );
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.notificationsFriendRequestAccept('avery'))
    );
    await expect(
      await body.findByTestId(
        Handles.notificationsFriendRequestDecline('avery')
      )
    ).toBeDisabled();
    outlastLoadingDelay(canvasElement);
    await expect(
      await body.findByRole('button', { name: 'Accepting…' })
    ).toBeDisabled();
    const sheet = body.getByRole('dialog', { name: 'Friend request' });
    const dialog = within(sheet);
    const back = dialog.getByRole('button', { name: 'Back to inbox' });
    await expect(back).toHaveFocus();
    await expect(back).toHaveAttribute(
      'aria-describedby',
      dialog.getByRole('status').id
    );
    await userEvent.tab();
    await expect(sheet.contains(sheet.ownerDocument.activeElement)).toBe(true);
    await userEvent.tab({ shift: true });
    await expect(back).toHaveFocus();
    advanceStoryTime(canvasElement, 16_000);
    await expect(
      await dialog.findByText(/Still waiting for confirmation/)
    ).toHaveAttribute('role', 'status');
    await expect(body.queryByTestId('toast')).toBeNull();
  },
};

/** A request being checked cannot be answered a second time after leaving the dialog. */
export const WaitingInInbox: Story = {
  args: { ...AnswerPending.args },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(await canvas.findByTestId(card));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.notificationsFriendRequestAccept('avery'))
    );
    await userEvent.click(
      await body.findByRole('button', { name: 'Back to inbox' })
    );
    await expect(
      await canvas.findByText('Waiting for confirmation…')
    ).toBeVisible();
    await expect(canvas.getByTestId(card)).toHaveFocus();
    await expect(canvas.queryByTestId(`${card}-decline`)).toBeNull();
    await expect(args.actions.performAction).toHaveBeenCalledTimes(1);
  },
};

/** A submitted decline is checked by receipt before offering any other choice. */
export const AnswerUnconfirmed: Story = {
  args: {
    actions: {
      ...storyCardActions(),
      performAction: fn(() =>
        Promise.reject(new InboxAnswerUnconfirmed(async () => {}))
      ),
    },
  },
  play: async ({ canvasElement }) => {
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(
      await within(canvasElement).findByTestId(`${card}-decline`)
    );
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await body.findByRole('dialog', { name: 'Friend request' })
    );
    await expect(
      await dialog.findByRole('button', { name: 'Check answer' })
    ).toHaveFocus();
    await expect(
      dialog.queryByRole('button', { name: /Retry|Change answer|Accept/ })
    ).toBeNull();
  },
};

/** Checking a saved answer returns to the requester after Review disappears. */
export const AnswerConfirmed: Story = {
  args: { ...AnswerUnconfirmed.args },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(await canvas.findByTestId(`${card}-decline`));
    await userEvent.click(
      await body.findByRole('button', { name: 'Back to inbox' })
    );
    await expect(canvas.getByTestId(card)).toHaveFocus();
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Review answer' })
    );
    await userEvent.click(
      await body.findByRole('button', { name: 'Check answer' })
    );
    await expect(await canvas.findByText('Answer confirmed.')).toBeVisible();
    await expect(canvas.getByTestId(card)).toHaveFocus();
    await expect(canvas.queryByTestId(`${card}-accept`)).toBeNull();
    await expect(args.actions.performAction).toHaveBeenCalledTimes(1);
  },
};

/** Retrying a failed decline cannot accept the request. */
export const AnswerFailed: Story = {
  args: {
    actions: {
      ...storyCardActions(),
      performAction: fn(() => Promise.reject(new Error('offline'))),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.notificationsFriendRequestCard('avery'))
    );
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(
        Handles.notificationsFriendRequestDecline('avery')
      )
    );
    const dialog = within(
      await body.findByRole('dialog', { name: 'Friend request' })
    );
    await expect(await dialog.findByText("Couldn't decline.")).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Retry decline' })
    ).toHaveFocus();
    await expect(
      dialog.getByRole('button', { name: 'Change answer' })
    ).toBeEnabled();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await expect(
      dialog.queryByRole('button', {
        name: /^(Accept|Decline|View profile|Try again)$/,
      })
    ).toBeNull();
  },
};

/** A failure on the inbox row keeps the same recovery path as the full request. */
export const CardDeclineFailed: Story = {
  args: {
    actions: {
      ...storyCardActions(),
      performAction: fn(() =>
        Promise.reject(inboxConnectionLost(new Error('offline')))
      ),
    },
  },
  play: async ({ args, canvasElement }) => {
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(
      await within(canvasElement).findByTestId(`${card}-decline`)
    );
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await body.findByRole('dialog', { name: 'Friend request' })
    );
    const retry = await dialog.findByRole('button', { name: 'Retry decline' });
    await expect(retry).toHaveFocus();
    await userEvent.click(retry);
    await expect(
      await dialog.findByTestId(Handles.friendRequestRefusal)
    ).toHaveTextContent('needs a connection');
    await expect(args.actions.performAction).toHaveBeenNthCalledWith(
      2,
      REQUEST.id,
      'decline'
    );
    await expect(dialog.queryByRole('button', { name: 'Accept' })).toBeNull();
  },
};

export const CardAcceptFailed: Story = {
  args: {
    actions: {
      ...storyCardActions(),
      performAction: fn(() => Promise.reject(new Error('offline'))),
    },
  },
  play: async ({ canvasElement }) => {
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(
      await within(canvasElement).findByTestId(`${card}-accept`)
    );
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await body.findByRole('dialog', { name: 'Friend request' })
    );
    await expect(
      await dialog.findByRole('button', { name: 'Retry accept' })
    ).toHaveFocus();
    await expect(
      dialog.getByTestId(Handles.friendRequestRefusal)
    ).toHaveTextContent("Couldn't accept.");
    await expect(
      dialog.queryByRole('button', { name: /^(Accept|Decline|View profile)$/ })
    ).toBeNull();
  },
};

export const RequestUnavailable: Story = {
  args: {
    actions: {
      ...storyCardActions(),
      performAction: fn(() =>
        Promise.reject(
          new InboxChoiceRefused(
            'NOTIFICATIONS_NOT_FOUND',
            'Request unavailable'
          )
        )
      ),
    },
  },
  play: async ({ canvasElement }) => {
    const card = Handles.notificationsFriendRequestCard('avery');
    await userEvent.click(
      await within(canvasElement).findByTestId(`${card}-accept`)
    );
    const body = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await body.findByRole('dialog', { name: 'Friend request' })
    );
    await expect(
      await dialog.findByTestId(Handles.friendRequestRefusal)
    ).toHaveTextContent('This friend request is no longer available.');
    await expect(
      dialog.getByRole('button', { name: 'Back to inbox' })
    ).toHaveFocus();
    await expect(
      dialog.queryByRole('button', {
        name: /Retry|Change answer|Accept|Decline|View profile/,
      })
    ).toBeNull();
  },
};
