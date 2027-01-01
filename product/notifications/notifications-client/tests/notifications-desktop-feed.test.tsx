import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { moderationAlias } from '@product/moderation-shared/alias';
import {
  moderationRulesOver,
  shippedModerationRules,
} from '@product/moderation-shared/moderation-rules';
import type { TeamRule } from '@product/moderation-shared/policy';
import { useInboxCards } from '@product/notifications-client/inbox-card-display';
import type { InboxItemFailure } from '@product/notifications-client/inbox-choice-failure';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import { NotificationsScreenView } from '@product/notifications-client/notifications-screen-view';
import {
  type Notification,
  TURN_NOTICE,
} from '@product/notifications-shared/notification';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

beforeAll(prefetchDeferred);

afterEach(cleanup);

const router: AppRouter = {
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

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const CARD = 'card-request';

const REQUEST: Notification = {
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

function mount(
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

function card(): JSX.Element {
  const actions = {
    performAction: mock(() => Promise.resolve()),
    markRead: mock(() => Promise.resolve()),
    archive: mock((_id: string) => Promise.resolve()),
  };
  return (
    <NotificationCardDefault
      interaction={REQUEST}
      actions={actions}
      onOpen={() => undefined}
      testID={CARD}
      actionTestID={(action) => `${CARD}-${action.id}`}
    />
  );
}

function showInvitation(size: typeof PHONE) {
  const invitation: Notification = {
    ...REQUEST,
    sourceNamespace: 'spaces',
    sourceType: 'space_invite',
    title:
      '@avery invited you to The Very Long Named Weekly Tournament Of Champions And Friends',
    body: 'Bring snacks. The tournament runs all evening and there will be several rounds of every game we have, so plan to stay a while.',
    actions: [],
  };
  const markRead = mock(async () => {});
  const open = mock(() => {});
  const [current, setCurrent] = createSignal(invitation);
  const actions = { markRead, archive: markRead, performAction: markRead };
  const changeFilter = mock(() => {});
  mount(
    size,
    () => (
      <NotificationsScreenView
        sections={[
          { key: 'needs_you', title: 'Needs you', items: [current()] },
        ]}
        filter="action_required"
        isLoading={false}
        markingAllRead={false}
        failure={null}
        renderCard={(item) => (
          <NotificationCardDefault
            interaction={item}
            actions={actions}
            testID={CARD}
          />
        )}
        onFilterChange={changeFilter}
        onMarkAllRead={() => {}}
      />
    ),
    { ...router, push: open }
  );
  return { invitation, markRead, open, changeFilter, setCurrent };
}

function rotatingInbox() {
  const [width, setWidth] = createSignal(1023);
  const viewport = {
    get width() {
      return width();
    },
    height: 768,
  };
  return {
    viewport,
    resize(to: number) {
      setWidth(to);
      flush();
    },
  };
}

test.each(['headline', 'reader'] as const)(
  'the invitation and its place survive reflow and return to the new %s',
  async (from) => {
    const { viewport, resize } = rotatingInbox();
    const { markRead, changeFilter } = showInvitation(viewport);
    const trigger = () =>
      from === 'headline'
        ? screen.getByTestId(CARD)
        : screen.getByRole('button', { name: 'Read full message' });
    const first = screen.getByTestId(CARD);
    trigger().focus();
    fireEvent.click(trigger());
    const reader = screen.getByRole('dialog', { name: 'Full message' });
    const back = within(reader).getByRole('button', { name: 'Back to inbox' });
    back.focus();
    const content = present(
      reader.querySelector<HTMLElement>('[data-component="ScrollView"]'),
      'Full message scroller'
    );
    content.scrollTop = 72;
    for (const width of [1024, 1023]) {
      resize(width);
      expect(first.isConnected).toBe(false);
      expect(screen.getByRole('dialog', { name: 'Full message' })).toBe(reader);
      expect(back).toHaveFocus();
      expect(content.isConnected).toBe(true);
      expect(content.scrollTop).toBe(72);
    }
    fireEvent.keyDown(back, { key: 'Escape' });
    await Promise.resolve();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toHaveFocus();
    expect(markRead).not.toHaveBeenCalled();
    expect(changeFilter).not.toHaveBeenCalled();
  }
);

test('the reader follows updated text and read state, never a replacement with the same id', async () => {
  const { invitation, markRead, setCurrent } = showInvitation(PHONE);
  const read = screen.getByRole('button', { name: 'Read full message' });
  read.focus();
  fireEvent.click(read);
  const reader = screen.getByRole('dialog', { name: 'Full message' });
  const mark = within(reader).getByRole('button', { name: 'Mark as read' });
  mark.focus();
  setCurrent({ ...invitation, isUnread: false, body: 'The date has changed.' });
  flush();
  await Promise.resolve();
  expect(reader.isConnected).toBe(true);
  expect(within(reader).getByText('The date has changed.')).toBeVisible();
  expect(
    within(reader).queryByRole('button', { name: 'Mark as read' })
  ).toBeNull();
  expect(
    within(reader).getByRole('button', { name: 'Back to inbox' })
  ).toHaveFocus();
  setCurrent({ ...invitation, sourceId: 'different' });
  flush();
  await Promise.resolve();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(mark);
  expect(markRead).not.toHaveBeenCalled();
  setCurrent(invitation);
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test.each([PHONE, DESKTOP])(
  'a long invitation can be read in full without changing the filter or read state at %o',
  (size) => {
    const { invitation, markRead, open, changeFilter, setCurrent } =
      showInvitation(size);
    const deepLink = { path: '/space/[id]', params: { id: 'test' } };
    const read = screen.getByRole('button', { name: 'Read full message' });
    read.focus();
    fireEvent.click(read);
    const dialog = within(screen.getByRole('dialog', { name: 'Full message' }));
    expect(dialog.getByText(invitation.title)).toBeVisible();
    expect(dialog.getByText(/plan to stay a while/)).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Back to inbox' }));
    expect(read).toHaveFocus();
    expect(screen.getByRole('img', { name: 'Unread' })).toBeTruthy();
    expect(markRead).not.toHaveBeenCalled();
    expect(changeFilter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(CARD));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(markRead).toHaveBeenCalledWith(invitation.id);
    setCurrent({ ...invitation, deepLink });
    flush();
    fireEvent.click(screen.getByTestId(CARD));
    expect(open).toHaveBeenCalledWith({
      pathname: '/space/[id]',
      params: { id: 'test' },
    });
    expect(markRead).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);

function wordsColumn(): Element | null {
  return (
    screen
      .getByTestId(`${CARD}-open`)
      .parentElement?.closest('[data-component="StackVertical"]') ?? null
  );
}

test('one offline warning and its named retry follow the affected card through a reordered inbox', () => {
  const second = { ...REQUEST, id: 'second', title: 'Another request' };
  const [items, update] = createSignal([REQUEST, second]);
  const retry = mock(async () => {});
  const failure: InboxItemFailure = {
    item: REQUEST,
    choice: 'archive',
    reason: 'connection-missing',
    retry,
  };
  mount(PHONE, () => (
    <NotificationsScreenView
      sections={[{ key: 'today', title: 'Today', items: items() }]}
      filter="all"
      isLoading={false}
      markingAllRead={false}
      failure={failure}
      renderCard={(item) => item.title}
      onFilterChange={() => {}}
      onMarkAllRead={() => {}}
    />
  ));
  const notice = screen.getByTestId(Handles.notificationsConnectionMissing);
  expect(notice).toHaveTextContent(REQUEST.title);
  expect(notice).not.toHaveTextContent(second.title);
  expect(notice.closest('[data-component="ToastStack"]')).toBeNull();
  expect(screen.getAllByRole('status')).toHaveLength(1);
  const button = within(notice).getByRole('button', { name: 'Retry Archive' });
  button.focus();
  update([second, REQUEST]);
  flush();
  expect(button).toHaveFocus();
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(1);
  update([{ ...REQUEST, sourceId: 'replacement' }, second]);
  flush();
  expect(
    screen.queryByTestId(Handles.notificationsConnectionMissing)
  ).toBeNull();
});

test('a nearby update reuses a moderated card until its rules change', () => {
  const item = {
    ...REQUEST,
    title: 'Your turn against @chess_cheater',
    payload: { fromUsername: 'chess_cheater', fromUserId: 'sender' },
  };
  let rules: readonly TeamRule[] = [
    { kind: 'username', name: 'chess_cheater', sinceMs: 0 },
  ];
  const listeners = new Set<() => void>();
  const moderation = moderationRulesOver({
    rules: () => rules,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const [other, update] = createSignal({ ...REQUEST, id: 'other' });
  let read: () => Notification | undefined = () => undefined;
  function Probe() {
    const cards = useInboxCards(() => [
      { key: 'today', title: 'Today', items: [item, other()] },
    ]);
    read = () => cards().cards.get(item.id)?.shown;
    return null;
  }
  renderWithI18n(() => (
    <ModerationProvider rules={moderation}>
      <Probe />
    </ModerationProvider>
  ));
  const first = read();
  expect(first?.title).toBe(`Your turn against ${moderationAlias('sender')}`);
  update((row) => ({ ...row, title: 'Changed' }));
  flush();
  expect(read()).toBe(first);
  rules = [];
  for (const listener of listeners) listener();
  flush();
  expect(read()?.title).toBe(item.title);
});

test('a nearby inbox update preserves focus on an unchanged card', () => {
  const [incoming, setIncoming] = createSignal(false);
  const [other, setOther] = createSignal({
    ...REQUEST,
    id: 'other',
    title: 'New',
  });
  const container = mount(PHONE, () => (
    <NotificationsScreenView
      sections={[
        {
          key: 'today',
          title: 'Today',
          items: incoming()
            ? [{ ...REQUEST, id: 'latest', title: 'Latest' }, REQUEST, other()]
            : [REQUEST, other()],
        },
      ]}
      isLoading={false}
      filter="all"
      failure={null}
      markingAllRead={false}
      renderCard={(item) => (item === REQUEST ? card() : item.title)}
      onFilterChange={() => undefined}
      onMarkAllRead={() => undefined}
    />
  ));
  const accept = screen.getByTestId(`${CARD}-accept`);
  accept.focus();
  flush();
  expect(document.activeElement === accept).toBe(true);
  setOther((row) => ({ ...row, title: 'Updated' }));
  flush();
  expect(container.textContent).toContain('Updated');
  expect(document.activeElement === accept).toBe(true);
  setIncoming(true);
  flush();
  expect(container.textContent).toContain('Latest');
  expect(document.activeElement === accept).toBe(true);
});

function mountFeed(first: Notification, second: Notification) {
  const opened = mock((_id: string) => undefined);
  const archive = mock((_id: string) => Promise.resolve());
  const performAction = mock((_id: string, _action: string) =>
    Promise.resolve()
  );
  mount(DESKTOP, () => (
    <NotificationsScreenView
      sections={[
        { key: 'today', title: 'Today', items: [first] },
        { key: 'yesterday', title: 'Yesterday', items: [second] },
      ]}
      isLoading={false}
      filter="all"
      failure={null}
      markingAllRead={false}
      renderCard={(interaction) => (
        <NotificationCardDefault
          interaction={interaction}
          actions={{
            performAction,
            markRead: () => Promise.resolve(),
            archive,
          }}
          onOpen={() => opened(interaction.id)}
          testID={interaction.id}
        />
      )}
      onFilterChange={() => undefined}
      onMarkAllRead={() => undefined}
    />
  ));
  return { opened, archive, performAction };
}

test('Open board keeps its visible label in the accessible name alongside the turn title', () => {
  const title = 'Your turn against @robin_42';
  const { opened } = mountFeed(
    {
      ...REQUEST,
      id: 'turn',
      sourceNamespace: 'game-session',
      sourceType: TURN_NOTICE,
      sourceId: 'game',
      title,
      actions: [],
    },
    REQUEST
  );
  const open = screen.getByRole('button', { name: `Open board ${title}` });
  expect(open.textContent).toBe('Open board');
  fireEvent.click(open);
  expect(opened.mock.calls).toEqual([['turn']]);
});

test('a cached reminder names only the moderated opponent in its text and controls', () => {
  const title = `Daily game against ${moderationAlias('sender')}`;
  const { opened } = mountFeed(
    {
      ...REQUEST,
      id: 'reminder',
      sourceType: TURN_NOTICE,
      sourceNamespace: 'game-session',
      sourceId: 'private-match',
      title: "You're low on time in your daily game against @support_staff",
      body: '3 hours left to move.',
      avatar: { fallbackLabel: '@support_staff' },
      createdAt: '2023-11-14T13:00:00.000Z',
      expiresAt: '2023-11-14T16:00:00.000Z',
      payload: {
        reminder: true,
        gameId: 'private-match',
        opponentUsername: 'support_staff',
        opponentUserId: 'sender',
      },
      actions: [],
    },
    REQUEST
  );
  expect(
    screen.getByText('The move deadline passed 6 hours ago.')
  ).toBeTruthy();
  expect(screen.getByText(title)).toBeTruthy();
  expect(
    screen.queryByText(/support_staff|private-match|low on time|left to move/)
  ).toBeNull();
  expect(
    screen.getByRole('button', { name: `More for ${title}` })
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: `Open board ${title}` }));
  expect(opened.mock.calls).toEqual([['reminder']]);
});

test('Open and More identify the right inbox item when moderated titles repeat', () => {
  const title = `Your turn against ${moderationAlias('sender')}`;
  const { opened, archive } = mountFeed(
    {
      ...REQUEST,
      title: 'Your turn against @support_staff',
      payload: { fromUsername: 'support_staff', fromUserId: 'sender' },
      actions: [],
    },
    { ...REQUEST, id: 'other', title, actions: [] }
  );
  expect(screen.getAllByText(title)).toHaveLength(2);
  for (const position of [1, 2]) {
    const target = `${title} (${position} of 2)`;
    const open = screen.getByRole('button', { name: `Open ${target}` });
    expect(open.textContent).toBe('Open');
    const more = screen.getByRole('button', { name: `More for ${target}` });
    expect(more.textContent).not.toContain(title);
    if (position === 2) {
      fireEvent.click(open);
      fireEvent.click(more);
    }
  }
  expect(opened.mock.calls).toEqual([['other']]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
  expect(archive.mock.calls).toEqual([['other']]);
});

test('repeated answers identify the card while a one-off answer keeps its short name', () => {
  const other = {
    ...REQUEST,
    id: 'other',
    title: '@riley sent you a friend request',
    actions: REQUEST.actions.filter((action) => action.id === 'accept'),
  };
  const { performAction } = mountFeed(REQUEST, other);
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  expect(
    screen.getByRole('button', { name: `Accept — ${REQUEST.title}` })
      .textContent
  ).toBe('Accept');
  fireEvent.click(
    screen.getByRole('button', { name: `Accept — ${other.title}` })
  );
  expect(performAction.mock.calls).toEqual([['other', 'accept']]);
});

// regression: notifications-desktop-rows-too-wide
// regression: notifications-column-stops-short
test('a desktop inbox takes the content column every page has', () => {
  const container = mount(DESKTOP, () => (
    <NotificationsScreenView
      sections={[{ key: 'today', title: 'Today', items: [REQUEST] }]}
      isLoading={false}
      filter="all"
      failure={null}
      markingAllRead={false}
      renderCard={(item) => item.title}
      onFilterChange={() => undefined}
      onMarkAllRead={() => undefined}
    />
  ));
  const header = container.querySelector<HTMLElement>(
    '[data-component="ScreenBaseHeader"]'
  );
  expect(header).not.toBeNull();
  expect(header?.style.maxWidth).toBe('');
  const body = container.querySelector('[data-component="CollectionBody"]');
  expect(body).not.toBeNull();
  expect(body?.closest('[style*="max-width"]')).toBeNull();
  expect(body?.closest('[style*="margin"]')).toBeNull();
});

// regression: notifications-desktop-actions-stacked
test('on a desktop a card answers beside its words, not under them', () => {
  mount(DESKTOP, card);
  const words = wordsColumn();
  const accept = screen.getByTestId(`${CARD}-accept`);
  expect(words?.contains(accept)).toBe(false);
  const row = screen.getByTestId(CARD);
  expect(row.contains(accept)).toBe(true);
  expect(row.contains(words)).toBe(true);
});

test('on a phone the answers stay stacked under the words', () => {
  mount(PHONE, card);
  const accept = screen.getByTestId(`${CARD}-accept`);
  expect(wordsColumn()?.contains(accept)).toBe(true);
});

// regression: inbox-phone-rows-tall
test('on a phone a card with answers says when it came on their row', () => {
  mount(PHONE, card);
  expect(screen.getAllByTestId('notification-card-meta')).toHaveLength(1);
  const meta = screen.getByTestId('notification-card-meta');
  expect(meta.textContent).toBe('25m ago');
  const accept = screen.getByTestId(`${CARD}-accept`);
  const row = accept.closest('[data-component="StackHorizontal"]');
  expect(row?.contains(meta)).toBe(true);
  expect(screen.getByTestId(`${CARD}-open`).contains(meta)).toBe(false);
  const menu = screen.getByTestId(Handles.notificationsCardMenu(CARD));
  const titleRow = screen.getByTestId(`${CARD}-open`).parentElement;
  expect(titleRow?.contains(menu)).toBe(true);
  expect(titleRow?.contains(accept)).toBe(false);
  expect(row?.parentElement?.contains(menu)).toBe(true);
});

test('a desktop card and a phone card with no answers keep the time under the title', () => {
  mount(DESKTOP, card);
  const meta = screen.getByTestId('notification-card-meta');
  expect(screen.getByTestId(`${CARD}-open`).contains(meta)).toBe(true);
  cleanup();
  mount(PHONE, () => (
    <NotificationCardDefault
      interaction={{ ...REQUEST, category: 'informational', actions: [] }}
      actions={{
        performAction: mock(() => Promise.resolve()),
        markRead: mock(() => Promise.resolve()),
        archive: mock((_id: string) => Promise.resolve()),
      }}
      onOpen={() => undefined}
      testID={CARD}
    />
  ));
  expect(
    screen
      .getByTestId(CARD)
      .contains(screen.getByTestId('notification-card-meta'))
  ).toBe(true);
});
