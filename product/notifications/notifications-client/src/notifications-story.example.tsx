import type {
  Notification,
  NotificationSection,
} from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { notificationCardTestId } from '@product/notifications-shared/notification-id';
import { serializeDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import { NotificationCardDefault } from './notification-card-default';

export function storyNotification(
  overrides: Partial<Notification> & Pick<Notification, 'id' | 'title'>
): Notification {
  return {
    sourceNamespace: 'spaces',
    sourceType: 'space_invite',
    sourceId: overrides.id,
    category: 'informational',
    createdAt: '2023-11-14T21:00:00.000Z',
    priority: 0,
    actions: [],
    payload: {},
    isUnread: false,
    isArchived: false,
    isDismissed: false,
    isActive: true,
    ...overrides,
  };
}

export function storyCardActions(): NotificationCardActions {
  return {
    performAction: fn(() => Promise.resolve()).mockName('performAction'),
    markRead: fn(() => Promise.resolve()).mockName('markRead'),
    archive: fn(() => Promise.resolve()).mockName('archive'),
  };
}

export function storyDefaultCard(
  actions: NotificationCardActions
): (interaction: Notification) => JSX.Element {
  return (interaction) => {
    const testID = notificationCardTestId({
      namespace: interaction.sourceNamespace,
      type: interaction.sourceType,
      id: interaction.sourceId,
    });
    return (
      <NotificationCardDefault
        interaction={interaction}
        actions={actions}
        testID={testID}
        actionTestID={(action) => `${testID}-${action.id}`}
      />
    );
  };
}

export function storySections(
  groups: readonly (readonly [string, readonly Notification[]])[]
): readonly NotificationSection[] {
  return groups.map(([title, items]) => ({
    key: title.toLowerCase().replace(/\s+/g, '_'),
    title,
    items,
  }));
}

function person(username: string, suffix: string) {
  return {
    fallbackLabel: `@${username}`,
    avatarConfig: serializeDefaultAvatarConfig(
      `5a1e0000-0000-4000-8000-0000000000${suffix}`
    ),
  };
}

export function storyFriendRequest(
  id: string,
  who: readonly [username: string, suffix: string],
  createdAt: string,
  isUnread: boolean
) {
  const [username, suffix] = who;
  return storyNotification({
    id,
    sourceNamespace: 'friends',
    sourceType: 'friend-request',
    category: 'action_required',
    title: `@${username} sent you a friend request`,
    avatar: person(username, suffix),
    createdAt,
    isUnread,
    priority: 10,
    actions: [
      { id: 'accept', label: 'Accept', variant: 'solid' },
      { id: 'decline', label: 'Decline', variant: 'ghost' },
    ],
    deepLink: {
      path: '/profile/user/[userId]',
      params: { userId: `5a1e0000-0000-4000-8000-0000000000${suffix}` },
    },
  });
}

export function storyDailyGame(
  id: string,
  who: readonly [username: string, suffix: string],
  text: {
    readonly title: string;
    readonly body?: string;
    readonly createdAt: string;
    readonly isUnread: boolean;
    readonly priority?: number;
    readonly expiresAt?: string;
  },
  sourceType: 'multiplayer-result' | 'multiplayer-turn'
) {
  const [username, suffix] = who;
  return storyNotification({
    id,
    sourceNamespace: 'game-session',
    sourceType,
    category:
      sourceType === 'multiplayer-result' ? 'informational' : 'action_required',
    avatar: person(username, suffix),
    ...text,
    ...(text.expiresAt ? { payload: { reminder: true, revision: 2 } } : {}),
    actions:
      sourceType === 'multiplayer-result'
        ? [{ id: 'dismiss', label: 'Dismiss', variant: 'ghost' }]
        : [],
    deepLink: { path: '/chess/multiplayer' },
  });
}

export function storyAccepted(
  id: string,
  who: readonly [username: string, suffix: string],
  createdAt: string,
  isUnread: boolean
) {
  const [username, suffix] = who;
  return storyNotification({
    id,
    sourceNamespace: 'friends',
    sourceType: 'friend-request-accepted',
    title: `@${username} accepted your friend request`,
    avatar: person(username, suffix),
    createdAt,
    isUnread,
    deepLink: {
      path: '/profile/user/[userId]',
      params: { userId: `5a1e0000-0000-4000-8000-0000000000${suffix}` },
    },
  });
}

export async function checkArchiveFailure(
  canvasElement: HTMLElement,
  retry?: () => Promise<void>
) {
  const canvas = within(canvasElement);
  const notice = await canvas.findByRole('alert');
  if (!retry) {
    await expect(notice).toHaveTextContent(
      'Archive is no longer available for “Daily game against @sam”'
    );
    await expect(canvas.queryByRole('button', { name: /Retry/ })).toBeNull();
    return;
  }
  await expect(notice).toHaveTextContent(
    'Archive failed for “Daily game against @sam”'
  );
  await userEvent.click(
    within(notice).getByRole('button', { name: 'Retry Archive' })
  );
  await expect(retry).toHaveBeenCalledTimes(1);
}

async function openFullMessage(
  canvasElement: HTMLElement,
  trigger: HTMLElement
) {
  await userEvent.click(trigger);
  const dialog = within(
    await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: 'Full message',
    })
  );
  await expect(
    dialog.getByText(/Tournament Of Champions And Friends/)
  ).toBeVisible();
  await expect(dialog.getByText(/plan to stay a while/)).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Mark as read' })
  ).toBeEnabled();
  return dialog;
}

async function fromTitle(canvasElement: HTMLElement) {
  const title = await within(canvasElement).findByText(
    /Tournament Of Champions And Friends/
  );
  await openFullMessage(canvasElement, title);
}

async function returnToInbox(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const read = await canvas.findByRole('button', { name: 'Read full message' });
  const dialog = await openFullMessage(canvasElement, read);
  await userEvent.click(dialog.getByRole('button', { name: 'Back to inbox' }));
  await expect(read).toHaveFocus();
  await expect(canvas.getByRole('img', { name: 'Unread' })).toBeVisible();
}

export const checkFullMessage = { fromTitle, returnToInbox };

export async function checkAnswerFailed(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole('button', { name: 'Dismiss' }));
  const retry = await canvas.findByRole('button', { name: 'Retry Dismiss' });
  await expect(retry).toHaveFocus();
  await expect(canvas.getByRole('alert')).toHaveTextContent(
    'Dismiss failed for “You won your daily game against @jordan_plays”'
  );
  await expect(
    within(canvasElement.ownerDocument.body).queryByTestId('toast')
  ).toBeNull();
  await userEvent.click(retry);
  await expect(
    await canvas.findByRole('button', { name: 'Retry Dismiss' })
  ).toHaveFocus();
}
