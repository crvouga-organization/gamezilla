import { afterEach, beforeAll, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  InboxChoiceRefused,
  inboxConnectionLost,
} from '@product/notifications-client/inbox-choice-failure';
import {
  createNotificationsActions,
  InboxAnswerUnconfirmed,
} from '@product/notifications-client/use-notifications-actions';
import { Handles } from '@product/test-ids-shared/handles';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';

import { cardId, REQUEST, showInbox } from './friend-request-inbox-fixture';

beforeAll(prefetchDeferred);
afterEach(cleanup);

async function openRequest() {
  fireEvent.click(screen.getByTestId(cardId));
  return within(await screen.findByRole('dialog', { name: 'Friend request' }));
}

test.each(['Accept', 'Decline'])(
  'a pending %s returns to the current requester after reflow and a read update',
  async (choice) => {
    const pending = Promise.withResolvers<void>();
    const inbox = showInbox(() => pending.promise);
    inbox.resize(1023);
    const first = screen.getByTestId(cardId);
    first.focus();
    const dialog = await openRequest();
    fireEvent.click(dialog.getByRole('button', { name: choice }));
    inbox.advance(16_000);
    inbox.resize(1024);
    expect(first.isConnected).toBe(false);
    inbox.update({ ...REQUEST, isUnread: false });
    const back = dialog.getByRole('button', { name: 'Back to inbox' });
    expect(back).toHaveFocus();
    fireEvent.click(back);
    await Promise.resolve();
    expect(screen.getByTestId(cardId)).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting');
    inbox.resize(1023);
    await Promise.resolve();
    expect(screen.getByTestId(cardId)).toHaveFocus();
    expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
    expect(screen.queryByTestId(`${cardId}-decline`)).toBeNull();
    fireEvent.click(screen.getByTestId(cardId));
    expect(screen.queryByRole('dialog')).toBeNull();
    pending.reject(new Error('offline'));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Review answer' })
    );
    expect(
      await screen.findByRole('button', {
        name: 'Retry ' + choice.toLowerCase(),
      })
    ).toHaveFocus();
    expect(inbox.calls).toEqual(['alex-request ' + choice.toLowerCase()]);
  }
);

test('an unconfirmed decline restores the request after Back and after Check answer removes Review', async () => {
  const inbox = showInbox(async () => {
    throw new InboxAnswerUnconfirmed(async () => {});
  });
  const decline = screen.getByTestId(`${cardId}-decline`);
  decline.focus();
  fireEvent.click(decline);
  const check = await screen.findByRole('button', { name: 'Check answer' });
  inbox.resize(1024);
  expect(check).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Back to inbox' }));
  await Promise.resolve();
  expect(screen.getByTestId(cardId)).toHaveFocus();
  expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
  const review = screen.getByRole('button', { name: 'Review answer' });
  review.focus();
  fireEvent.click(review);
  const answer = await screen.findByRole('button', { name: 'Check answer' });
  inbox.resize(390);
  expect(answer).toHaveFocus();
  fireEvent.click(answer);
  await screen.findByText('Answer confirmed.');
  expect(screen.getByTestId(cardId)).toHaveFocus();
  expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test.each(['Accept', 'Decline'])(
  'a slow %s can be left without making a second answer available',
  async (choice) => {
    const pending = Promise.withResolvers<void>();
    const inbox = showInbox(() => pending.promise);
    const card = screen.getByTestId(cardId);
    card.focus();
    const dialog = await openRequest();
    fireEvent.click(dialog.getByRole('button', { name: choice }));
    const status = dialog.getByRole('status');
    expect(status).toHaveTextContent(
      choice === 'Accept' ? 'Accepting' : 'Declining'
    );
    const back = dialog.getByRole('button', { name: 'Back to inbox' });
    expect(back).toHaveFocus();
    expect(back).toHaveAttribute('aria-describedby', status.id);
    inbox.advance(16_000);
    expect(dialog.getByRole('status')).toHaveTextContent('Still waiting');
    expect(screen.queryByTestId('toast')).toBeNull();
    fireEvent.click(back);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card).toHaveFocus();
    inbox.update({ ...REQUEST, isUnread: false });
    expect(screen.getByRole('status')).toHaveTextContent('Waiting');
    fireEvent.click(screen.getByTestId(cardId));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(inbox.calls).toEqual(['alex-request ' + choice.toLowerCase()]);
    pending.reject(new Error('offline'));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Review answer' })
    );
    expect(
      await screen.findByRole('button', {
        name: 'Retry ' + choice.toLowerCase(),
      })
    ).toHaveFocus();
    expect(inbox.calls).toHaveLength(1);
  }
);

test('after timeout, reopening checks the same decline before allowing another answer', async () => {
  const harness = createHarnessClock();
  let submissions = 0;
  let rejected = false;
  const opened: unknown[] = [];
  const actions = createNotificationsActions({
    mutate: async () => ({ ok: true, mutationId: 'attempt-' + ++submissions }),
    openOperation: (_mutation, selection) => {
      opened.push(selection);
      return {
        subscribe: () => () => {},
        getSnapshot: () =>
          rejected
            ? { phase: 'rejected', code: 'OFFLINE', message: 'private reason' }
            : { phase: 'accepted', executing: true },
      };
    },
    timers: harness.timers,
  });
  const inbox = showInbox(
    () => actions.performAction(REQUEST.id, 'decline'),
    harness
  );
  const dialog = await openRequest();
  fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
  await waitFor(() => expect(opened).toHaveLength(1));
  inbox.advance(30_000);
  expect(
    await dialog.findByRole('button', { name: 'Check answer' })
  ).toHaveFocus();
  expect(
    dialog.queryByRole('button', {
      name: /Accept|Retry|Change answer|View profile/,
    })
  ).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Back to inbox' }));
  expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Review answer' }));
  rejected = true;
  fireEvent.click(await screen.findByRole('button', { name: 'Check answer' }));
  expect(
    await screen.findByRole('button', { name: 'Retry decline' })
  ).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Change answer' })).toBeEnabled();
  expect(opened).toEqual([
    { mutationId: 'attempt-1' },
    { mutationId: 'attempt-1' },
  ]);
  expect(screen.queryByText(/private reason/)).toBeNull();
  expect(submissions).toBe(1);
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test('a check that confirms an answer locks the old request until it updates', async () => {
  const inbox = showInbox(async () => {
    throw new InboxAnswerUnconfirmed(async () => {});
  });
  const dialog = await openRequest();
  fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
  fireEvent.click(await dialog.findByRole('button', { name: 'Check answer' }));
  await screen.findByText('Answer confirmed.');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

const SAM = {
  ...REQUEST,
  id: 'request-sam',
  sourceId: 'request-2',
  title: '@sam sent a friend request',
  payload: { fromUsername: 'sam', fromUserId: 'sam', requestId: 'request-2' },
};

test('a confirmed answer hands off to the next request when the receipt leaves the inbox', async () => {
  const inbox = showInbox(async () => {
    throw new InboxAnswerUnconfirmed(async () => {});
  });
  inbox.update(REQUEST, SAM);
  const dialog = await openRequest();
  fireEvent.click(dialog.getByRole('button', { name: 'Decline' }));
  fireEvent.click(await dialog.findByRole('button', { name: 'Check answer' }));
  await screen.findByText('Answer confirmed.');
  expect(screen.getByTestId(cardId)).toHaveFocus();
  inbox.update(SAM);
  await Promise.resolve();
  expect(
    screen.getByTestId(Handles.notificationsFriendRequestCard('sam'))
  ).toHaveFocus();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test('returning from an unavailable request retires the stale answer while read updates keep arriving', async () => {
  const inbox = showInbox(async () => {
    throw new InboxChoiceRefused('NOTIFICATIONS_NOT_FOUND', 'private reason');
  });
  const accept = screen.getByTestId(`${cardId}-accept`);
  accept.focus();
  fireEvent.click(accept);
  const back = await screen.findByRole('button', { name: 'Back to inbox' });
  fireEvent.click(back);
  await Promise.resolve();
  expect(screen.getByTestId(cardId)).toHaveFocus();
  expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
  inbox.update({ ...REQUEST, isUnread: false });
  await Promise.resolve();
  expect(screen.getByTestId(cardId)).toHaveFocus();
  expect(screen.queryByTestId(`${cardId}-decline`)).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('no longer available');
  expect(screen.queryByText('private reason')).toBeNull();
  const review = await openRequest();
  expect(review.getByRole('button', { name: 'Back to inbox' })).toHaveFocus();
  expect(
    review.queryByRole('button', { name: /Accept|Decline|Retry/ })
  ).toBeNull();
  expect(inbox.calls).toEqual(['alex-request accept']);
});

async function openOtherRequest(inbox: ReturnType<typeof showInbox>) {
  inbox.update(REQUEST, SAM);
  fireEvent.click(
    screen.getByTestId(Handles.notificationsFriendRequestCard('sam'))
  );
  return screen.findByRole('dialog', { name: 'Friend request' });
}

test('a late decline failure stays with its card while another request is open', async () => {
  const pending = Promise.withResolvers<void>();
  const inbox = showInbox(() => pending.promise);
  fireEvent.click(screen.getByTestId(`${cardId}-decline`));
  const other = await openOtherRequest(inbox);
  pending.reject(new Error('offline'));
  await screen.findByText('Review answer');
  expect(other).toBeVisible();
  expect(other).toHaveTextContent('@sam');
  expect(screen.queryByTestId(`${cardId}-accept`)).toBeNull();
  expect(inbox.calls).toEqual(['alex-request decline']);
});

test('a late success after Escape never closes a different request or enables a second answer', async () => {
  const pending = Promise.withResolvers<void>();
  const inbox = showInbox(() => pending.promise);
  const dialog = await openRequest();
  fireEvent.click(dialog.getByRole('button', { name: 'Accept' }));
  inbox.advance(8_000);
  expect(dialog.getByRole('status')).toHaveTextContent('Still waiting');
  fireEvent.keyDown(dialog.getByRole('button', { name: 'Back to inbox' }), {
    key: 'Escape',
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const next = await openOtherRequest(inbox);
  pending.resolve();
  await screen.findByText('Answer confirmed.');
  expect(next).toBeVisible();
  expect(within(next).getByRole('button', { name: 'Decline' })).toBeEnabled();
  expect(screen.queryByTestId(`${cardId}-decline`)).toBeNull();
  expect(inbox.calls).toEqual(['alex-request accept']);
});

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
  await Promise.resolve();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('tab', { name: 'All' })).toHaveFocus();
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
