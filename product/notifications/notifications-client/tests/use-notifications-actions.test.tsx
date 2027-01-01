import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OperationOutcome } from '@platform/sync-engine-results-shared/operation-outcome';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import {
  InboxChoiceRefused,
  type InboxItemFailure,
  inboxChoiceFailure,
} from '@product/notifications-client/inbox-choice-failure';
import { reportingActions } from '@product/notifications-client/notifications-screen';
import {
  createNotificationsActions,
  InboxAnswerUnconfirmed,
} from '@product/notifications-client/use-notifications-actions';
import type { Notification } from '@product/notifications-shared/notification';

type Submission = { readonly name: string; readonly args: unknown };

function mountActions(options: {
  readonly mutate: (name: string) => MutateResult;
  readonly outcome?: () => OperationOutcome<unknown> | null;
}) {
  const time = createHarnessClock();
  const submitted: Submission[] = [];
  const opened: unknown[] = [];
  const actions = createNotificationsActions({
    mutate: async (mutation, args) => {
      submitted.push({ name: mutation.name, args });
      return options.mutate(mutation.name);
    },
    openOperation: (_def, selection) => {
      opened.push(selection);
      return {
        getSnapshot: () => options.outcome?.() ?? null,
        subscribe: () => () => undefined,
      };
    },
    timers: time.timers,
  });
  return { actions, submitted, opened, time };
}

const ACCEPTED: MutateResult = { ok: true, mutationId: 'm1' };
const OFFLINE: MutateResult = {
  ok: false,
  failures: [
    {
      rule: 'markNotificationRead',
      code: 'OFFLINE',
      message: 'This action needs a connection.',
    },
  ],
};

async function failureOf(run: Promise<void>): Promise<unknown> {
  try {
    await run;
  } catch (error) {
    return error;
  }
  return null;
}

describe('the inbox choices are engine mutations', () => {
  test('each choice submits its mutation with the notification id', async () => {
    const { actions, submitted } = mountActions({ mutate: () => ACCEPTED });
    await actions.markRead('n1');
    await actions.archive('n2');
    await actions.dismiss('n3');
    await actions.markAllRead();
    expect(submitted).toEqual([
      { name: 'markNotificationRead', args: { notificationId: 'n1' } },
      { name: 'archiveNotification', args: { notificationId: 'n2' } },
      { name: 'dismissNotification', args: { notificationId: 'n3' } },
      { name: 'markAllNotificationsRead', args: {} },
    ]);
  });

  test('a choice made without a connection is told it needs one', async () => {
    const { actions } = mountActions({ mutate: () => OFFLINE });
    const error = await failureOf(actions.markRead('n1'));
    expect(error).toBeInstanceOf(InboxChoiceRefused);
    expect(inboxChoiceFailure(error, () => false)).toBe('connection-missing');
  });

  test('a refusal by the inbox is a refusal, not a missing connection', async () => {
    const { actions } = mountActions({
      mutate: () => ({
        ok: false,
        failures: [
          {
            rule: 'archiveNotification',
            code: 'NOTIFICATIONS_NOT_FOUND',
            message: 'Notification not found',
          },
        ],
      }),
    });
    const error = await failureOf(actions.archive('gone'));
    expect(inboxChoiceFailure(error, () => true)).toBe('refused');
  });
});

describe('performing a notification action', () => {
  test('resolves once the server operation succeeded', async () => {
    const { actions, submitted, opened } = mountActions({
      mutate: () => ACCEPTED,
      outcome: () => ({ phase: 'succeeded', result: { notificationId: 'n1' } }),
    });
    await actions.performAction('n1', 'accept');
    expect(submitted).toEqual([
      {
        name: 'performNotificationAction',
        args: { notificationId: 'n1', actionId: 'accept' },
      },
    ]);
    expect(opened).toEqual([{ mutationId: 'm1' }]);
  });

  test('rejects with the server refusal and its message', async () => {
    const { actions } = mountActions({
      mutate: () => ACCEPTED,
      outcome: () => ({
        phase: 'rejected',
        code: 'FRIENDS_FORBIDDEN',
        message: 'Friend request is not pending.',
      }),
    });
    const error = await failureOf(actions.performAction('n1', 'accept'));
    expect(error).toBeInstanceOf(InboxChoiceRefused);
    expect(error).toHaveProperty('message', 'Friend request is not pending.');
    expect(inboxChoiceFailure(error, () => true)).toBe('refused');
  });

  test('without a connection nothing is submitted to wait on', async () => {
    const { actions, opened } = mountActions({ mutate: () => OFFLINE });
    const error = await failureOf(actions.performAction('n1', 'accept'));
    expect(inboxChoiceFailure(error, () => false)).toBe('connection-missing');
    expect(opened).toEqual([]);
  });
});

describe('checking a submitted notification action', () => {
  test('an outcome that cannot be known keeps its submitted receipt', async () => {
    const { actions } = mountActions({
      mutate: () => ACCEPTED,
      outcome: () => ({ phase: 'unresolved', reason: 'unknown_outcome' }),
    });
    const error = await failureOf(actions.performAction('n1', 'accept'));
    expect(error).toBeInstanceOf(InboxAnswerUnconfirmed);
  });

  test('losing the observer after submission cannot offer a fresh answer', async () => {
    const actions = createNotificationsActions({
      mutate: async () => ACCEPTED,
      openOperation: () => {
        throw new Error('unavailable');
      },
      timers: createHarnessClock().timers,
    });
    const error = await failureOf(actions.performAction('n1', 'accept'));
    expect(error).toBeInstanceOf(InboxAnswerUnconfirmed);
  });

  test('an overdue operation checks its original receipt without submitting a second answer', async () => {
    let settled = false;
    const { actions, time, opened, submitted } = mountActions({
      mutate: () => ACCEPTED,
      outcome: () =>
        settled
          ? { phase: 'succeeded', result: {} }
          : { phase: 'accepted', executing: true },
    });
    const pending = failureOf(actions.performAction('n1', 'accept'));
    await Promise.resolve();
    await Promise.resolve();
    time.clock.advance(30_000);
    const error = await pending;
    expect(error).toBeInstanceOf(InboxAnswerUnconfirmed);
    expect(inboxChoiceFailure(error, () => true)).toBe('failed');
    settled = true;
    if (error instanceof InboxAnswerUnconfirmed) await error.check();
    expect(opened).toEqual([{ mutationId: 'm1' }, { mutationId: 'm1' }]);
    expect(submitted).toHaveLength(1);
  });
});

test('the retryable answer owns offline feedback even when marking read settles late', async () => {
  const { actions } = mountActions({ mutate: () => OFFLINE });
  const reports: (string | null)[] = [];
  const inbox = reportingActions(
    actions,
    (failure) => reports.push(failure),
    () => false
  );
  await inbox.markRead('n1');
  expect(reports).toEqual(['connection-missing']);
  const reading = inbox.markRead('n1');
  const answer = await failureOf(inbox.performAction('n1', 'accept'));
  await reading;
  expect(inboxChoiceFailure(answer, () => false)).toBe('connection-missing');
  expect(answer).toBeInstanceOf(InboxChoiceRefused);
  expect(reports).toEqual(['connection-missing', null]);
});

function inboxWithPending(choice: 'markRead' | 'markAllRead') {
  const { actions } = mountActions({ mutate: () => OFFLINE });
  const reports: (string | null)[] = [];
  const pending = Promise.withResolvers<void>();
  const inbox = reportingActions(
    { ...actions, [choice]: () => pending.promise },
    (failure) => reports.push(failure),
    () => false
  );
  return { inbox, reports, pending };
}

test('a late mark-all success cannot clear a newer archive failure', async () => {
  const { inbox, reports, pending: all } = inboxWithPending('markAllRead');
  const pending = inbox.markAllRead();
  await inbox.archive('n1');
  all.resolve();
  await pending;
  expect(reports).toEqual(['connection-missing']);
});

test('a new mark-all failure takes precedence over an earlier read', async () => {
  const { inbox, reports, pending: read } = inboxWithPending('markRead');
  const pending = inbox.markRead('n1');
  await inbox.markAllRead();
  read.resolve();
  await pending;
  expect(reports).toEqual(['connection-missing']);
});

test('a pending mark-all failure leaves a newer answer in charge of feedback', async () => {
  const { inbox, reports, pending: all } = inboxWithPending('markAllRead');
  const pending = inbox.markAllRead();
  const answer = await failureOf(inbox.performAction('n1', 'accept'));
  all.reject(new Error('offline'));
  await pending;
  expect(answer).toBeInstanceOf(InboxChoiceRefused);
  expect(reports).toEqual([null]);
});

test('a retryable answer remembers losing the connection before the toast is read', async () => {
  const { actions } = mountActions({ mutate: () => ACCEPTED });
  const request = Promise.withResolvers<void>();
  let online = true;
  const inbox = reportingActions(
    { ...actions, performAction: () => request.promise },
    () => {},
    () => online
  );
  const pending = failureOf(inbox.performAction('n1', 'accept'));
  online = false;
  const interrupted = new Error('No response');
  request.reject(interrupted);
  const error = await pending;
  online = true;
  expect(inboxChoiceFailure(error)).toBe('connection-missing');
  expect(error).toHaveProperty('cause', interrupted);
});

test('connection changes preserve explicit refusals and online failures', async () => {
  const { actions } = mountActions({ mutate: () => ACCEPTED });
  for (const cause of [
    new InboxChoiceRefused('GONE', 'Handled'),
    new Error('Unknown'),
  ]) {
    const inbox = reportingActions(
      { ...actions, performAction: () => Promise.reject(cause) },
      () => {},
      () => !(cause instanceof InboxChoiceRefused)
    );
    expect(await failureOf(inbox.performAction('n1', 'accept'))).toBe(cause);
  }
});

const TURN: Notification = {
  id: 'turn-1',
  title: 'Your move',
  sourceNamespace: 'game-session',
  sourceId: 'game-1',
  sourceType: 'multiplayer-turn',
  category: 'action_required',
  createdAt: '2026-01-01T00:00:00.000Z',
  priority: 1,
  actions: [],
  payload: {},
  isUnread: true,
  isActive: true,
  isDismissed: false,
  isArchived: false,
};

function failedTurn() {
  const { actions, submitted } = mountActions({ mutate: () => OFFLINE });
  let item: Notification | undefined = TURN;
  const reports: (InboxItemFailure | undefined)[] = [];
  const inbox = reportingActions(
    actions,
    (_failure, choice) => reports.push(choice),
    () => false,
    (id) => (item?.id === id ? item : undefined)
  );
  return {
    inbox,
    submitted,
    reports,
    update: (next?: Notification) => {
      item = next;
    },
  };
}

test('a failed menu choice retries only the selected turn, once per attempt', async () => {
  const { inbox, submitted, reports } = failedTurn();
  await inbox.muteTurn?.(TURN.id, true);
  const first = reports[0];
  expect(first).toMatchObject({
    item: TURN,
    choice: 'mute',
    reason: 'connection-missing',
  });
  await Promise.all([first?.retry(), first?.retry()]);
  const mute = {
    name: 'setTurnMuted',
    args: { notificationId: TURN.id, muted: true },
  };
  expect(submitted).toEqual([mute, mute]);
  const second = reports[1];
  await inbox.archive(TURN.id);
  await second?.retry();
  expect(submitted).toHaveLength(3);
  expect(reports[2]?.choice).toBe('archive');
});

test.each([
  undefined,
  { ...TURN, sourceId: 'game-2' },
  { ...TURN, isUnread: false },
  { ...TURN, isActive: false },
])(
  'a stale mark-read retry cannot change a removed, replaced or settled turn (%o)',
  async (next) => {
    const { inbox, submitted, reports, update } = failedTurn();
    await inbox.markRead(TURN.id);
    expect(reports[0]?.choice).toBe('read');
    update(next);
    await reports[0]?.retry();
    expect(submitted).toHaveLength(1);
  }
);
