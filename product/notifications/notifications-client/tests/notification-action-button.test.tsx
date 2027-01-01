import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { InboxChoiceRefused } from '@product/notifications-client/inbox-choice-failure';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import { InboxAnswerUnconfirmed } from '@product/notifications-client/use-notifications-actions';
import type { Notification } from '@product/notifications-shared/notification';
import type {
  NotificationAction,
  NotificationCardActions,
} from '@product/notifications-shared/notification-action';

import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';

afterEach(cleanup);

const NOW_MS = Date.parse('2023-11-14T22:00:00.000Z');
const BUTTON = 'invite-accept';

const STILL = {
  clock: { now: () => NOW_MS },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

const ACTION: NotificationAction = {
  id: 'accept',
  label: 'Join',
  variant: 'ghost',
};

const INVITE: Notification = {
  id: 'invite-1',
  sourceNamespace: 'spaces',
  sourceType: 'space_invite',
  sourceId: 'invite-1',
  category: 'action_required',
  title: '@sam invited you to Quick connect four',
  createdAt: '2023-11-14T21:00:00.000Z',
  priority: 0,
  actions: [ACTION],
  payload: {},
  isUnread: true,
  isArchived: false,
  isDismissed: false,
  isActive: true,
};

function mountButton(performAction: NotificationCardActions['performAction']) {
  const actions: NotificationCardActions = {
    performAction,
    markRead: () => Promise.resolve(),
    archive: () => Promise.resolve(),
  };
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext scope="conversation">
        <ModerationProvider rules={shippedModerationRules()}>
          <NotificationCardDefault
            interaction={INVITE}
            actions={actions}
            testID={INVITE.id}
            actionTestID={() => BUTTON}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

test('an answer that worked says nothing: the card updates in place', async () => {
  const performAction = mock(() => Promise.resolve());
  mountButton(performAction);
  fireEvent.click(screen.getByTestId(BUTTON));
  await waitFor(() => expect(performAction).toHaveBeenCalledTimes(1));
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.getByTestId(BUTTON).textContent).toContain('Join');
});

test('a refused answer explains which action failed without exposing private server text', async () => {
  mountButton(() =>
    Promise.reject(new InboxChoiceRefused('GONE', 'Already handled'))
  );
  fireEvent.click(screen.getByTestId(BUTTON));
  const notice = await screen.findByRole('alert');
  expect(notice).toHaveTextContent('Join');
  expect(notice).toHaveTextContent(INVITE.title);
  expect(notice).toHaveTextContent('no longer');
  expect(notice).not.toHaveTextContent('Already handled');
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
});

test('a failed answer keeps focus and retries the same action on the same item', async () => {
  let attempts = 0;
  const perform = mock(async (_id: string, _action: string) => {
    attempts += 1;
    if (attempts === 1) throw new Error('boom');
  });
  mountButton(perform);
  const button = screen.getByTestId(BUTTON);
  button.focus();
  fireEvent.click(button);
  const retry = await screen.findByRole('button', { name: 'Retry Join' });
  expect(retry).toHaveFocus();
  expect(screen.getByRole('alert')).toHaveTextContent('Join');
  expect(screen.getByRole('alert')).toHaveTextContent(INVITE.title);
  expect(screen.queryByTestId('toast')).toBeNull();
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(perform.mock.calls).toEqual([
    [INVITE.id, ACTION.id],
    [INVITE.id, ACTION.id],
  ]);
  expect(screen.getByRole('button', { name: 'Join' })).toHaveFocus();
});

test('a delayed failure leaves focus on the message the reader has moved to', async () => {
  const pending = Promise.withResolvers<void>();
  mountButton(() => pending.promise);
  const join = screen.getByTestId(BUTTON);
  join.focus();
  fireEvent.click(join);
  const headline = screen.getByTestId(`${INVITE.id}-open`);
  headline.focus();
  pending.reject(new Error('offline'));
  expect(
    await screen.findByRole('button', { name: 'Retry Join' })
  ).toBeEnabled();
  expect(headline).toHaveFocus();
});

test('checking an unconfirmed join reuses the submitted answer', async () => {
  const check = mock(async () => {});
  const perform = mock(async () => {
    throw new InboxAnswerUnconfirmed(check);
  });
  mountButton(perform);
  fireEvent.click(screen.getByTestId(BUTTON));
  const checkResult = await screen.findByRole('button', { name: 'Check Join' });
  expect(checkResult).toHaveFocus();
  expect(screen.getByRole('alert')).toHaveTextContent(INVITE.title);
  expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
  fireEvent.click(checkResult);
  await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  expect(perform).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alert')).toBeNull();
});
