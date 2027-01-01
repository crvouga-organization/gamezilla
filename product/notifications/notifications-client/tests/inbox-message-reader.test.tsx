import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { NotificationCardDefault } from '@product/notifications-client/notification-card-default';
import { NotificationsScreenView } from '@product/notifications-client/notifications-screen-view';
import type { Notification } from '@product/notifications-shared/notification';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { CARD, DESKTOP, mount, PHONE, REQUEST, router } from './inbox-fixture';

beforeAll(prefetchDeferred);
afterEach(cleanup);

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

test.each(['headline', 'reader', 'touch reader'] as const)(
  'the invitation and its place survive reflow and return to the new %s',
  async (from) => {
    const { viewport, resize } = rotatingInbox();
    const { markRead, changeFilter } = showInvitation(viewport);
    const trigger = () =>
      from === 'headline'
        ? screen.getByTestId(CARD)
        : screen.getByRole('button', { name: 'Read full message' });
    const first = screen.getByTestId(CARD);
    if (from !== 'touch reader') trigger().focus();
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

test('an inactive message stays readable without offering a stale action', async () => {
  const { invitation, setCurrent, markRead } = showInvitation(PHONE);
  const trigger = screen.getByRole('button', { name: 'Read full message' });
  trigger.focus();
  fireEvent.click(trigger);
  const reader = screen.getByRole('dialog', { name: 'Full message' });
  const mark = within(reader).getByRole('button', { name: 'Mark as read' });
  mark.focus();
  setCurrent({ ...invitation, isActive: false });
  flush();
  await Promise.resolve();
  const back = within(reader).getByRole('button', { name: 'Back to inbox' });
  expect(back).toHaveFocus();
  expect(
    within(reader).queryByRole('button', { name: 'Mark as read' })
  ).toBeNull();
  fireEvent.click(mark);
  expect(markRead).not.toHaveBeenCalled();
  setCurrent({ ...invitation, isDismissed: true });
  flush();
  await Promise.resolve();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Read full message' })
  ).toHaveFocus();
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
