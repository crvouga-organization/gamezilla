import { afterEach, beforeAll, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import type { InboxChoiceFailure } from '@product/notifications-client/inbox-choice-failure';
import { NotificationsScreenView } from '@product/notifications-client/notifications-screen-view';
import type { PushSwitch } from '@product/notifications-client/push-switch';
import type {
  Notification,
  NotificationFilter,
  NotificationSection,
} from '@product/notifications-shared/notification';
import { NEEDS_YOU_SECTION_KEY } from '@product/notifications-shared/notifications-sections';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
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

function notification(id: string, title: string): Notification {
  return {
    id,
    sourceNamespace: 'friends',
    sourceType: 'friend-request',
    sourceId: id,
    category: 'action_required',
    title,
    createdAt: '2023-11-14T21:00:00.000Z',
    priority: 0,
    actions: [],
    payload: {},
    isUnread: true,
    isArchived: false,
    isDismissed: false,
    isActive: true,
  };
}

const SECTIONS: readonly NotificationSection[] = [
  {
    key: NEEDS_YOU_SECTION_KEY,
    title: 'Needs you',
    items: [notification('request', '@jordan sent you a friend request')],
  },
  {
    key: 'today',
    title: 'Today',
    items: [notification('accepted', '@morgan accepted your friend request')],
  },
];

function renderInbox(
  size: { width: number; height: number },
  filter: NotificationFilter = 'all',
  failure: () => InboxChoiceFailure | null = () => null,
  {
    sections = SECTIONS,
    offer,
    mark = () => undefined,
    pending = () => false,
  }: {
    sections?: readonly NotificationSection[];
    offer?: PushSwitch;
    mark?: () => void;
    pending?: () => boolean;
  } = {}
): HTMLElement {
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext
        scope="task"
        viewport={size}
        destination={router}
        collection={size}
      >
        <ModerationProvider rules={shippedModerationRules()}>
          <NotificationsScreenView
            sections={sections}
            pushOffer={offer}
            isLoading={false}
            filter={filter}
            failure={failure()}
            markingAllRead={pending()}
            renderCard={(item) => item.title}
            onFilterChange={() => undefined}
            onMarkAllRead={mark}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}

function deviceOffer() {
  let asks = 0;
  const [on, setOn] = createSignal(false);
  const [zone, setZone] = createSignal<string>();
  const offer: PushSwitch = {
    state: () => (on() ? 'on' : 'off'),
    on,
    neverAsked: () => !on(),
    failed: () => false,
    look: async () => {},
    change: async (next) => {
      asks += 1;
      setOn(next);
    },
    quiet: {
      zone,
      change: async (next) => {
        setZone(next ?? undefined);
      },
    },
  };
  return { offer, asks: () => asks, zone };
}

const TURN = {
  ...notification('turn', 'Move now'),
  sourceType: 'multiplayer-turn',
};
const TURNS = [
  { key: NEEDS_YOU_SECTION_KEY, title: 'Daily games', items: [TURN] },
];

test.each([PHONE, DESKTOP])(
  'on %o, device settings follow pending work and open without requesting permission',
  (size) => {
    const { offer, asks, zone } = deviceOffer();
    renderInbox(size, 'all', undefined, {
      sections: [
        {
          key: NEEDS_YOU_SECTION_KEY,
          title: 'Needs you',
          items: [TURN, notification('invite', 'Reply now')],
        },
        {
          key: 'today',
          title: 'Today',
          items: [notification('read', 'Game finished')],
        },
      ],
      offer,
    });
    expect(screen.queryByRole('switch')).toBeNull();
    const settings = screen.getByRole('button', {
      name: 'Notification settings',
    });
    expect(
      screen.getByText('Reply now').compareDocumentPosition(settings) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      settings.compareDocumentPosition(
        screen.getByRole('heading', { name: 'Activity' })
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    settings.focus();
    fireEvent.click(settings);
    const dialog = within(
      screen.getByRole('dialog', { name: 'Notification settings' })
    );
    expect(asks()).toBe(0);
    fireEvent.click(
      dialog.getByRole('switch', { name: 'Notify me on this device' })
    );
    expect(asks()).toBe(1);
    fireEvent.click(dialog.getByRole('switch', { name: 'Quiet hours' }));
    expect(zone()).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('switch')).toBeNull();
    expect(settings).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  }
);

test('Your turn offers device settings after the board on an eligible device', () => {
  const { offer } = deviceOffer();
  renderInbox(PHONE, 'turns', undefined, { sections: TURNS, offer });
  const settings = screen.getByRole('button', {
    name: 'Notification settings',
  });
  expect(
    screen.getByText('Move now').compareDocumentPosition(settings) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
});

test('the device offer stays out of unrelated, empty and ineligible inboxes', () => {
  const { offer } = deviceOffer();
  for (const [filter, sections] of [
    ['all', []],
    ['all', SECTIONS],
    ['turns', []],
    ['action_required', TURNS],
    ['archived', TURNS],
    [
      'all',
      [
        {
          key: NEEDS_YOU_SECTION_KEY,
          title: 'Needs you',
          items: [{ ...TURN, isActive: false }],
        },
      ],
    ],
  ] as const) {
    renderInbox(PHONE, filter, undefined, { sections, offer });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Notification settings' })
    ).toBeNull();
    cleanup();
  }
  renderInbox(PHONE, 'all', undefined, {
    sections: TURNS,
  });
  expect(
    screen.queryByRole('button', { name: 'Notification settings' })
  ).toBeNull();
});

test.each([
  ['all', "You're all caught up"],
  ['action_required', 'Nothing needs your attention'],
  ['archived', 'Nothing archived'],
  ['turns', 'No moves waiting'],
] as const)('the empty %s inbox announces its result', (filter, heading) => {
  renderInbox(PHONE, filter, undefined, { sections: [] });
  expect(screen.getByRole('status')).toHaveTextContent(heading);
});

test.each([PHONE, DESKTOP])(
  'a bulk error stays with a single retry in the first heading without moving tab focus at %o',
  (size) => {
    const [failure, setFailure] = createSignal<InboxChoiceFailure | null>(null);
    const container = renderInbox(size, 'all', failure);
    const tab = screen.getByRole('tab', { name: 'All' });
    tab.focus();
    setFailure('failed');
    flush();
    const notice = screen.getByTestId(Handles.notificationsChoiceFailed);
    expect(notice.closest('[data-component="ToastStack"]')).toBeNull();
    expect(notice.closest('[role="tabpanel"]')).toBeTruthy();
    expect(notice).toHaveAttribute('role', 'alert');
    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();
    const retry = screen.getByRole('button', { name: 'Retry Mark all read' });
    expect(retry).toBe(screen.getByTestId(Handles.notificationsMarkAllRead));
    expect(retry).toHaveAttribute('aria-describedby', notice.id);
    expect(
      container.querySelector('[data-component="CollectionControls"]')
    ).toBeNull();
    expect(document.activeElement).toBe(tab);
  }
);

test('when pending disables Mark all read, a failed attempt returns to its retry unless the reader moved', () => {
  const [failure, setFailure] = createSignal<InboxChoiceFailure | null>(null);
  const [pending, setPending] = createSignal(false);
  renderInbox(PHONE, 'all', failure, { pending });
  const action = screen.getByRole('button', { name: 'Mark all read' });
  action.focus();
  setPending(true);
  action.blur();
  flush();
  expect(action).toBeDisabled();
  setFailure('connection-missing');
  setPending(false);
  flush();
  expect(
    screen.getByRole('button', { name: 'Retry Mark all read' })
  ).toHaveFocus();
  setPending(true);
  flush();
  const tab = screen.getByRole('tab', { name: 'All' });
  tab.focus();
  setPending(false);
  flush();
  expect(tab).toHaveFocus();
});

test('retrying Mark all read keeps the control, guards pending and drops a refused choice', () => {
  const [failure, setFailure] = createSignal<InboxChoiceFailure | null>(null);
  const [pending, setPending] = createSignal(false);
  let calls = 0;
  renderInbox(PHONE, 'all', failure, {
    pending,
    mark: () => {
      calls++;
      setPending(true);
    },
  });
  const action = screen.getByRole('button', { name: 'Mark all read' });
  action.focus();
  setFailure('connection-missing');
  flush();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Mark all read needs a connection.'
  );
  expect(screen.getByRole('button', { name: 'Retry Mark all read' })).toBe(
    action
  );
  expect(action).toHaveFocus();
  fireEvent.click(action);
  expect(action).toBeDisabled();
  fireEvent.click(action);
  expect(calls).toBe(1);
  setPending(false);
  setFailure('refused');
  flush();
  expect(screen.getByRole('alert')).toHaveTextContent('refused');
  expect(screen.queryByRole('button', { name: /Mark all read/ })).toBeNull();
  setFailure(null);
  flush();
  expect(screen.getByRole('button', { name: 'Mark all read' })).toBeEnabled();
});

test.each(['turns', 'action_required', 'archived'] as const)(
  'the %s tab cannot mark unseen notifications read',
  (filter) => {
    renderInbox(PHONE, filter);
    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();
  }
);

test('the whole inbox keeps the bulk read action', () => {
  renderInbox(PHONE);
  expect(screen.getByRole('button', { name: 'Mark all read' })).toBeTruthy();
});

const MAX_ANCESTORS = 1000;

function insetsBetween(heading: HTMLElement, body: Element | null): string[] {
  const insets: string[] = [];
  let node: HTMLElement | null = heading;
  for (
    let depth = 0;
    depth < MAX_ANCESTORS && node !== null && node !== body;
    depth++
  ) {
    for (const name of node.classList) {
      if (/^p[xl]-ui-/.test(name) && !name.endsWith('-none')) insets.push(name);
    }
    node = node.parentElement;
  }
  return insets;
}

// regression: notifications-needs-you-in-desktop-aside
test('on a desktop Needs you leads the list under All, with no side column', () => {
  const container = renderInbox(DESKTOP);
  expect(container.querySelector('[data-component="CollectionAside"]')).toBe(
    null
  );
  const body = container.querySelector('[data-component="CollectionBody"]');
  const needsYou = screen.getByRole('heading', { name: /Needs you/ });
  const activity = screen.getByRole('heading', { name: 'Activity' });
  expect(body?.contains(needsYou)).toBe(true);
  expect(body?.contains(activity)).toBe(true);
  expect(
    needsYou.compareDocumentPosition(activity) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});

// regression: notifications-section-headings-indented
test('on a phone every heading starts on the list edge, like the title and chips', () => {
  const container = renderInbox(PHONE);
  const body = container.querySelector('[data-component="CollectionBody"]');
  expect(body).not.toBe(null);
  for (const name of [/Needs you/, 'Activity', 'Today']) {
    const heading = screen.getByRole('heading', { name });
    expect(insetsBetween(heading, body)).toEqual([]);
  }
});

// regression: notifications-filter-chip-echoes-heading
test('no filter chip repeats a heading of the list under it', () => {
  renderInbox(DESKTOP);
  const chips = screen.getAllByRole('tab').map((chip) => chip.textContent);
  expect(chips).toEqual(['All', 'Your turn', 'Action needed', 'Archived']);
  const headings = screen
    .getAllByRole('heading')
    .map((heading) => heading.textContent ?? '');
  for (const chip of chips) {
    expect(headings.some((heading) => heading.startsWith(chip ?? ''))).toBe(
      false
    );
  }
});

// regression: inbox-count-badge-floats
test('the Needs you count is centred on its heading', () => {
  renderInbox(DESKTOP);
  const count = screen.getByTestId('notifications-group-count');
  expect(count.querySelector('[data-component="Badge"]')?.textContent).toBe(
    '1'
  );
  const row = count.parentElement;
  expect(row?.className).toContain('items-center');
  expect(row?.querySelector('h2')?.textContent).toBe('Needs you');
});
