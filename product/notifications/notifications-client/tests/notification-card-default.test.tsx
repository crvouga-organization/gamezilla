import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  type ClockContextValue,
  ClockProvider,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  type I18nContext,
  useLingui,
} from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import type { PushSwitch } from '@product/notifications-client/push-switch';
import { PushSwitchContext } from '@product/notifications-client/push-switch-context';
import { storyPush } from '@product/notifications-client/push-switch-row.example';
import type { TurnClock } from '@product/notifications-client/turn-reminder';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationAction } from '@product/notifications-shared/notification-action';
import { TIME_CRITICAL_PRIORITY } from '@product/notifications-shared/notifications-sections';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { type Accessor, createSignal, flush } from 'solid-js';

// Menus open in the same turn as the press; load their panel first.
beforeAll(prefetchDeferred);

afterEach(cleanup);

const NOW_MS = Date.parse('2023-11-14T22:00:00.000Z');
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const CARD = 'card-invite';

const STILL = {
  clock: { now: () => NOW_MS },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

function invite(actions: readonly NotificationAction[]): Notification {
  return {
    id: 'invite-1',
    sourceNamespace: 'spaces',
    sourceType: 'space_invite',
    sourceId: 'invite-1',
    category: 'action_required',
    title: '@sam invited you to Quick connect four',
    createdAt: '2023-11-14T21:00:00.000Z',
    priority: 0,
    actions,
    payload: {},
    isUnread: true,
    isArchived: false,
    isDismissed: false,
    isActive: true,
  };
}

function mountCard(
  interaction: Notification | Accessor<Notification>,
  time: ClockContextValue = STILL,
  turnClock?: Accessor<TurnClock>,
  push: PushSwitch | null = null
) {
  const actions = {
    performAction: mock(() => Promise.resolve()),
    markRead: mock(() => Promise.resolve()),
    archive: mock((_id: string) => Promise.resolve()),
    muteTurn: mock((_id: string, _muted: boolean) => Promise.resolve()),
  };
  const open = mock(() => undefined);
  let language: I18nContext | undefined;
  renderWithI18n(() => {
    language = useLingui();
    return (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext>
          <ModerationProvider rules={shippedModerationRules()}>
            <PushSwitchContext value={() => push}>
              <NotificationCardDefault
                interaction={
                  typeof interaction === 'function'
                    ? interaction()
                    : interaction
                }
                turnClock={turnClock?.()}
                actions={actions}
                onOpen={open}
                testID={CARD}
                actionTestID={(action) => `${CARD}-${action.id}`}
              />
            </PushSwitchContext>
          </ModerationProvider>
        </TaskContext>
      </ClockProvider>
    );
  });
  return {
    ...actions,
    open,
    i18n: present(language, 'language of the inbox').i18n(),
  };
}

test("Archive waits in the card's More menu and sets the card aside", () => {
  const actions = mountCard(
    invite([{ id: 'accept', label: 'Join', variant: 'ghost' }])
  );
  expect(screen.queryByTestId(Handles.notificationsArchive(CARD))).toBeNull();
  const more = screen.getByRole('button', { name: 'More' });
  expect(more).toBe(screen.getByTestId(Handles.notificationsCardMenu(CARD)));
  fireEvent.click(more);
  const archive = screen.getByRole('menuitem', { name: 'Archive' });
  expect(archive).toBe(screen.getByTestId(Handles.notificationsArchive(CARD)));
  fireEvent.click(archive);
  expect(actions.archive).toHaveBeenCalledWith('invite-1');
});

test('an answer unavailable for a reason shows the reason, not a dead button', () => {
  mountCard(
    invite([
      {
        id: 'accept',
        label: 'Join',
        variant: 'ghost',
        disabled: true,
        disabledReason: 'Space is full',
      },
    ])
  );
  expect(screen.getByText('Space is full')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
  expect(screen.queryByTestId(`${CARD}-accept`)).toBeNull();
});

test('an available answer stays a button beside the card words', () => {
  mountCard(invite([{ id: 'accept', label: 'Join', variant: 'ghost' }]));
  expect(screen.getByTestId(`${CARD}-accept`).textContent).toContain('Join');
});

test('a card whose every answer is unavailable is plainly inactive', () => {
  mountCard(
    invite([
      {
        id: 'accept',
        label: 'Join',
        variant: 'ghost',
        disabled: true,
        disabledReason: 'Space is full',
      },
    ])
  );
  const reason = screen
    .getByText('Space is full')
    .closest('[data-component="Badge"]');
  expect(reason?.getAttribute('data-intent')).toBe('neutral');
  const title = screen.getByText('@sam invited you to Quick connect four');
  expect(title.className).not.toContain('textLabel');
  expect(title.className).toContain('text-text-secondary');
});

test('a card that waits on you without answers says its next step', () => {
  const opened = mock(() => undefined);
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext>
        <ModerationProvider rules={shippedModerationRules()}>
          <NotificationCardDefault
            interaction={invite([])}
            actions={{
              performAction: () => Promise.resolve(),
              markRead: () => Promise.resolve(),
              archive: () => Promise.resolve(),
            }}
            onOpen={opened}
            testID={CARD}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(opened).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId(CARD).textContent).toContain('@sam invited you');
});

test('an informational card offers no open step, only its More menu', () => {
  mountCard({ ...invite([]), category: 'informational' });
  expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
  expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();
});

// regression: inbox-unread-only-a-heavier-title
test('an unread card leads with a named unread dot; a read card has none', () => {
  mountCard(invite([{ id: 'accept', label: 'Join', variant: 'ghost' }]));
  const dot = screen.getByRole('img', { name: 'Unread' });
  expect(dot.getAttribute('data-status')).toBe('unread');
  cleanup();
  mountCard({
    ...invite([{ id: 'accept', label: 'Join', variant: 'ghost' }]),
    isUnread: false,
  });
  expect(screen.queryByRole('img', { name: 'Unread' })).toBeNull();
});

// regression: inbox-card-stacked-metadata
test('when and what share one caption line', () => {
  mountCard({ ...invite([]), subtitle: 'Space invite' });
  expect(screen.getByText('1h ago · Space invite')).toBeTruthy();
});

// regression: inbox-archive-full-weight-text
test('the card menu is a quiet icon with no visible word', () => {
  mountCard(invite([{ id: 'accept', label: 'Join', variant: 'ghost' }]));
  const more = screen.getByRole('button', { name: 'More' });
  expect(more.getAttribute('data-component')).toBe('IconButton');
  expect(more.textContent ?? '').not.toContain('More');
  expect(screen.queryByText('Archive')).toBeNull();
});

// regression: inbox-archive-icon-on-every-card
test('Archive is not a control on the card face; it waits in the menu', () => {
  mountCard(invite([{ id: 'accept', label: 'Join', variant: 'ghost' }]));
  expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  expect(screen.queryByTestId(Handles.notificationsArchive(CARD))).toBeNull();
  expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();
});

// regression: notifications-update-dismiss-solid
test("an update's only choice stays outlined; a card that waits on you keeps its solid answer", () => {
  mountCard({
    ...invite([{ id: 'dismiss', label: 'Dismiss', variant: 'ghost' }]),
    category: 'informational',
    title: 'You won your daily game against @jordan_plays',
  });
  const dismiss = screen.getByTestId(`${CARD}-dismiss`);
  expect(dismiss.getAttribute('data-face')).toBe('neutral-outline');
  cleanup();
  mountCard(invite([{ id: 'accept', label: 'Accept', variant: 'solid' }]));
  expect(screen.getByTestId(`${CARD}-accept`).getAttribute('data-face')).toBe(
    'primary'
  );
});

// regression: notification-unread-dot-shifts-title
test('read and unread titles start at the same x: the dot lives in a fixed gutter', () => {
  for (const isUnread of [true, false]) {
    mountCard({ ...invite([]), isUnread });
    const title = screen.getByText(/invited you to Quick connect four/);
    expect(title.querySelector('[data-component="StatusDot"]')).toBeNull();
    const dots = document.querySelectorAll('[data-component="StatusDot"]');
    expect(dots).toHaveLength(1);
    expect(dots[0]?.getAttribute('aria-hidden') === 'true').toBe(!isUnread);
    cleanup();
  }
});

function turn(priority: number, body: string): Notification {
  return {
    ...invite([]),
    id: `turn-${priority}`,
    sourceNamespace: 'game-session',
    sourceType: 'multiplayer-turn',
    title: "You're low on time in your daily game against @sam",
    body,
    priority,
  };
}

function reminder(): Notification {
  return {
    ...turn(TIME_CRITICAL_PRIORITY, '3 hours left to move.'),
    avatar: { fallbackLabel: '@sam' },
    createdAt: new Date(NOW_MS).toISOString(),
    expiresAt: new Date(NOW_MS + 3 * HOUR_MS).toISOString(),
    payload: { revision: 4, reminder: true, left: '3 hours' },
    isUnread: false,
  };
}

test('More mutes and unmutes only this turn without opening or archiving the board', () => {
  const [item, setItem] = createSignal(reminder());
  const actions = mountCard(item, STILL, undefined, storyPush('on'));
  expect(screen.getByRole('button', { name: 'Open board' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: /Mute turns/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeEnabled();
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Mute turns for this game' })
  );
  expect(actions.muteTurn.mock.calls).toEqual([[item().id, true]]);
  setItem({ ...item(), pushMuted: true, isArchived: true });
  flush();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  expect(screen.queryByRole('menuitem', { name: 'Archive' })).toBeNull();
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Unmute turns for this game' })
  );
  expect(actions.muteTurn.mock.calls).toEqual([
    [item().id, true],
    [item().id, false],
  ]);
  expect(actions.open).not.toHaveBeenCalled();
  expect(actions.markRead).not.toHaveBeenCalled();
  expect(actions.archive).not.toHaveBeenCalled();
  expect(actions.performAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open board' }));
  expect(actions.open).toHaveBeenCalledTimes(1);
});

test('More respects other devices, existing mutes, and unavailable push', () => {
  const off = storyPush('off');
  for (const [push, interaction, label] of [
    [
      { ...off, otherDevices: () => true },
      reminder(),
      'Mute turns for this game',
    ],
    [off, { ...reminder(), pushMuted: true }, 'Unmute turns for this game'],
    [off, reminder(), null],
    [null, { ...reminder(), pushMuted: true }, null],
    [storyPush('on'), invite([]), null],
  ] as const) {
    mountCard(interaction, STILL, undefined, push);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(
      screen.queryByRole('menuitem', { name: /mute turns/i })?.textContent ??
        null
    ).toBe(label);
    cleanup();
  }
});

test('an open inbox counts down the same read reminder and shows when its deadline passed', () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  const actions = mountCard(reminder(), time);
  const urgent = document.querySelector('[data-inbox-urgency="time-critical"]');
  expect(urgent?.textContent).toContain('3 hours left');
  time.clock.advance(HOUR_MS + MINUTE_MS);
  flush();
  expect(screen.getByText('1 hour, 59 minutes left to move.')).toBeTruthy();
  time.clock.set(NOW_MS + 3 * HOUR_MS - 1);
  flush();
  expect(screen.getByText('1 minute left to move.')).toBeTruthy();
  time.clock.advance(1);
  flush();
  expect(screen.getByText('The move deadline has passed.')).toBeTruthy();
  expect(document.querySelector('[data-inbox-urgency]')).toBeNull();
  time.clock.advance(6 * HOUR_MS);
  flush();
  expect(screen.getByText('9h ago')).toBeTruthy();
  expect(
    screen.getByText('The move deadline passed 6 hours ago.')
  ).toBeTruthy();
  expect(screen.queryByText(/left to move|low on time/)).toBeNull();
  expect(screen.queryByRole('img', { name: 'Unread' })).toBeNull();
  expect(actions.markRead).not.toHaveBeenCalled();
  expect(actions.performAction).not.toHaveBeenCalled();
  expect(actions.archive).not.toHaveBeenCalled();
  expect(screen.getAllByRole('button', { name: 'Open board' })).toHaveLength(1);
  cleanup();
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test.each([
  [DAY_MS, '1 day'],
  [DAY_MS - 5, '1 day'],
  [6 * HOUR_MS, '6 hours'],
  [6 * HOUR_MS - 5, '6 hours'],
  [DAY_MS + 2 * HOUR_MS, '1 day, 2 hours'],
  [2 * DAY_MS, '2 days'],
  [HOUR_MS, '1 hour'],
  [5 * HOUR_MS + 20 * MINUTE_MS, '5 hours, 20 minutes'],
  [40 * MINUTE_MS, '40 minutes'],
  [MINUTE_MS, '1 minute'],
  [1, '1 minute'],
])('the inbox rounds %d ms remaining up to %s', (ms, text) => {
  mountCard({ ...reminder(), expiresAt: new Date(NOW_MS + ms).toISOString() });
  expect(screen.getByText(`${text} left to move.`)).toBeTruthy();
});

test('a database timestamp with an offset changes at the deadline, including milliseconds', () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  mountCard({ ...reminder(), expiresAt: '2023-11-15 00:00:00.123+02' }, time);
  time.clock.advance(122);
  flush();
  expect(screen.getByText('1 minute left to move.')).toBeTruthy();
  time.clock.advance(1);
  flush();
  expect(screen.getByText('The move deadline has passed.')).toBeTruthy();
});

test('a locale switch updates the wording and units without restarting the reminder', () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  const { i18n } = mountCard(reminder(), time);
  expect(screen.getByText('3 hours left to move.')).toBeTruthy();
  time.clock.advance(HOUR_MS);
  i18n.loadAndActivate({
    locale: 'fr',
    messages: {
      fVYkhm: ['Il reste ', ['time'], ' pour jouer.'],
      '6TYRcF': ['Le délai est passé il y a ', ['time'], '.'],
    },
  });
  flush();
  expect(screen.getByText('Il reste 2 heures pour jouer.')).toBeTruthy();
  time.clock.advance(3 * HOUR_MS);
  flush();
  expect(screen.getByText('Le délai est passé il y a 1 heure.')).toBeTruthy();
});

test('a cached move deadline uses the server offset and stays qualified until reconnect', () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  const [status, setStatus] = createSignal({
    online: false,
    serverAheadMs: HOUR_MS + 1,
  });
  mountCard(reminder(), time, status);
  expect(
    screen.getByText('2 hours until the last known move deadline.')
  ).toBeTruthy();
  time.clock.advance(2 * HOUR_MS - 1);
  flush();
  expect(
    screen.getByText('The last known move deadline has passed.')
  ).toBeTruthy();
  expect(screen.queryByText(/won|lost|left to move/)).toBeNull();
  setStatus({ online: true, serverAheadMs: 0 });
  flush();
  expect(screen.getByText('1 hour, 1 minute left to move.')).toBeTruthy();
});

test('a new turn replaces the cached countdown before the old deadline can fire', () => {
  const time = createHarnessClock({ startMs: NOW_MS });
  const [current, update] = createSignal(reminder());
  mountCard(current, time);
  expect(screen.getByText('3 hours left to move.')).toBeTruthy();
  update({
    ...turn(10, "It's your turn."),
    id: current().id,
    title: "It's your turn in your daily game against @sam",
    payload: { revision: 6 },
  });
  flush();
  time.clock.advance(4 * HOUR_MS);
  flush();
  expect(screen.queryByText(/deadline|left to move/)).toBeNull();
  expect(screen.getByText("It's your turn.")).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Unread' })).toBeTruthy();
});

test.each(['unknown', '2023-11-14T23:00:00', '3'])(
  'an ambiguous deadline %s stays unknown even with a saved duration',
  (expiresAt) => {
    mountCard({ ...reminder(), expiresAt }, STILL, () => ({
      online: false,
      serverAheadMs: 0,
    }));
    expect(screen.getByText('Reconnect to check the clock.')).toBeTruthy();
    expect(screen.queryByText(/left to move|low on time|passed/)).toBeNull();
    expect(document.querySelector('[data-inbox-urgency]')).toBeNull();
  }
);

test('a legacy reminder with no deadline never replays an old countdown', () => {
  mountCard(turn(TIME_CRITICAL_PRIORITY, '3 hours left to move.'));
  expect(screen.queryByText(/left to move|low on time/)).toBeNull();
  expect(screen.getByText('Open the board to check the clock.')).toBeTruthy();
  cleanup();
  mountCard(turn(10, "It's your turn."));
  expect(document.querySelector('[data-inbox-urgency]')).toBeNull();
  expect(screen.getByText("It's your turn.")).toBeTruthy();
});

test('an archived card does not offer to archive it again', () => {
  mountCard({ ...invite([]), isArchived: true, isUnread: false });
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
});
