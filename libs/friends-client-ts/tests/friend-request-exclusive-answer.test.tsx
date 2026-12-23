import { afterEach, expect, test } from 'bun:test';
import { AcceptDeclinePills } from '@libs/friends-client-ts/friend-action-pill-buttons';
import { FriendRequestDecisionModal } from '@libs/friends-client-ts/friend-request-decision-modal';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import type { Notification } from '@libs/notifications-shared-ts/notification';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext, TaskSession } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { Show } from 'solid-js';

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
        viewport={{ width: 390, height: 844 }}
        destination={trackedRouter}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <TaskSession scope="conversation">
            <Show
              when={kind === 'pills'}
              fallback={
                <FriendRequestDecisionModal
                  visible
                  interaction={interaction}
                  actions={{
                    performAction: (_id, action) => perform(action),
                    markRead: () => Promise.resolve(),
                    archive: () => Promise.resolve(),
                  }}
                  onClose={() => {
                    closes += 1;
                  }}
                />
              }
            >
              <AcceptDeclinePills
                onAccept={() => perform('accept')}
                onDecline={() => perform('decline')}
              />
            </Show>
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
      const pending = Promise.withResolvers<undefined>();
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
      const told = (await screen.findByTestId('toast')).textContent;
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
    const pending = Promise.withResolvers<undefined>();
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
  renderAnswers('modal', () => Promise.resolve(undefined), request);
  expect(screen.queryByRole('button', { name: 'View profile' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
});

test('the modal respects a disabled published answer', () => {
  renderAnswers('modal', () => Promise.resolve(undefined), {
    ...REQUEST,
    actions: REQUEST.actions.map((action) => ({
      ...action,
      disabled: action.id === 'accept',
    })),
  });
  expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
});
