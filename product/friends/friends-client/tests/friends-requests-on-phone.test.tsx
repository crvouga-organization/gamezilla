import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext, TaskSession } from '@platform/ui-semantic-client/testing';
import { FriendRequestRows } from '@product/friends-client/friend-request-rows';
import {
  FriendRequestRow,
  FriendRequestsAsideView,
  OutgoingRequestRow,
} from '@product/friends-client/friend-requests-aside';
import { FriendRequestsEntryView } from '@product/friends-client/friend-requests-entry';
import { FriendsListScreenView } from '@product/friends-client/friends-list-screen-view';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const ASKERS = ['quinn', 'dana_r'];
const OLDER_REQUESTS = [...ASKERS, 'riley', 'ren', 'imani'];
const CASEY = {
  userId: 'casey',
  username: markWritten('username', 'casey'),
  avatarConfig: null,
  friendsSince: '2024-01-01T00:00:00.000Z',
};

function profile(id: string) {
  return {
    userId: id,
    username: markWritten('username', id),
    avatarConfig: null,
  };
}

function requestFixture(
  incoming: readonly string[],
  outgoing: readonly string[]
) {
  const [askers, setAskers] = createSignal(incoming);
  const [recipients, setRecipients] = createSignal(outgoing);
  const answers: string[] = [];
  const opened: string[] = [];
  let waitingForSync = false;
  const answer = async (
    id: string,
    action: 'accept' | 'decline' | 'cancel'
  ) => {
    answers.push(`${action} ${id}`);
    if (waitingForSync) return;
    const update = action === 'cancel' ? setRecipients : setAskers;
    update((ids) => ids.filter((person) => person !== id));
  };
  const request = (id: string) => (
    <FriendRequestRow
      profile={profile(id)}
      onOpen={() => opened.push(id)}
      onAccept={() => answer(id, 'accept')}
      onDecline={() => answer(id, 'decline')}
    />
  );
  const sent = (id: string) => (
    <OutgoingRequestRow
      profile={profile(id)}
      onOpen={() => opened.push(id)}
      onCancel={() => answer(id, 'cancel')}
    />
  );
  const props = {
    get incomingIds() {
      return askers();
    },
    get outgoingCount() {
      return recipients().length;
    },
    get outgoing() {
      return <FriendRequestRows outgoing ids={recipients()} request={sent} />;
    },
    request,
  };
  const delayRemoval = () => {
    waitingForSync = true;
  };
  return { props, answers, opened, setAskers, setRecipients, delayRemoval };
}

function renderFriends(
  size: typeof PHONE,
  incoming: readonly string[] = ASKERS,
  outgoing: readonly string[] = [],
  friends: readonly (typeof CASEY)[] = [CASEY]
) {
  const harness = createHarnessClock();
  const { props, ...state } = requestFixture(incoming, outgoing);
  const { container, unmount } = renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext scope="content" viewport={size} destination={router}>
        <ModerationProvider rules={shippedModerationRules()}>
          <TaskSession collection={size}>
            <FriendsListScreenView
              status="ready"
              friends={friends}
              aside={
                <FriendRequestsAsideView
                  incomingIds={props.incomingIds}
                  request={props.request}
                  outgoingCount={props.outgoingCount}
                  outgoing={props.outgoing}
                />
              }
              requests={
                <FriendRequestsEntryView
                  incomingIds={props.incomingIds}
                  request={props.request}
                  outgoingCount={props.outgoingCount}
                  outgoing={props.outgoing}
                />
              }
              onOpenFriend={() => undefined}
              onFindFriends={() => undefined}
              onRetry={() => Promise.resolve()}
            />
          </TaskSession>
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { container, unmount, ...state };
}

function phoneEntry() {
  return screen.getByRole('button', { name: /Friend requests/ });
}

test('a pending outgoing request is visible without an incoming badge or delivery claim', () => {
  const { setRecipients } = renderFriends(PHONE, [], ['lee']);
  expect(phoneEntry()).toHaveTextContent('1 outgoing request is pending.');
  expect(screen.queryByText('None')).toBeNull();
  expect(screen.queryByTestId('friend-requests-count')).toBeNull();
  expect(screen.queryByText('Request sent')).toBeNull();
  setRecipients([]);
  flush();
  expect(screen.getByText('None')).toBeVisible();
});

test.each([PHONE, DESKTOP])(
  'the first new person receives focus after each request page at %p',
  (size) => {
    const ids = Array.from({ length: 9 }, (_, i) => `player_${i + 1}`);
    renderFriends(size, ids);
    if (size === PHONE) fireEvent.click(phoneEntry());
    for (const [first, total] of [
      [5, 8],
      [9, 9],
    ] as const) {
      const more = screen.getByRole('button', { name: /Show more requests/ });
      more.focus();
      fireEvent.click(more);
      flush();
      expect(document.activeElement).toBe(
        screen.getByText(`@player_${first}`).closest('a')
      );
      expect(screen.getByText(`${total} requests shown`)).toHaveAttribute(
        'aria-live',
        'polite'
      );
    }
  }
);

test('the desktop count includes pending outgoing requests without claiming delivery', () => {
  const { setRecipients } = renderFriends(DESKTOP, [], ['lee']);
  expect(screen.getByText('1 outgoing request is pending.')).toBeVisible();
  expect(screen.getByText('Nobody is waiting on you')).toBeVisible();
  setRecipients(['lee', 'sam']);
  flush();
  expect(screen.getByText('2 outgoing requests are pending.')).toBeVisible();
  setRecipients([]);
  flush();
  expect(screen.queryByText(/outgoing requests?/)).toBeNull();
});

test.each([PHONE, DESKTOP])('older requests remain reachable at %p', (size) => {
  const ids = Array.from({ length: 9 }, (_, i) => `player_${i + 1}`);
  renderFriends(size, ids);
  expect(screen.getByText('9')).toBeVisible();
  if (size === PHONE) fireEvent.click(phoneEntry());
  expect(screen.getAllByText('Asked you')).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: /Show more requests/ }));
  expect(screen.getAllByText('Asked you')).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: /Show more requests/ }));
  expect(
    screen.getAllByText(/^@player_/).map((row) => row.textContent)
  ).toEqual(ids.map((id) => `@${id}`));
  expect(
    screen.queryByRole('button', { name: /Show more requests/ })
  ).toBeNull();
  expect(
    screen.getByRole('button', {
      name: 'Decline friend request from @player_9',
    })
  ).toBeVisible();
});

test.each([PHONE, DESKTOP])(
  'answering keeps the next person reachable and only senders can cancel at %p',
  async (size) => {
    const { answers, opened } = renderFriends(size, ['quinn'], ['lee', 'sam']);
    if (size === PHONE) {
      expect(phoneEntry()).toHaveTextContent('Incoming 1');
      expect(phoneEntry()).toHaveTextContent(
        '2 outgoing requests are pending.'
      );
      fireEvent.click(phoneEntry());
    }
    expect(screen.getByTestId('friend-requests-count')).toHaveTextContent('1');
    expect(
      screen.getAllByRole('button', { name: /^Cancel request to / })
    ).toHaveLength(2);
    expect(
      screen.getAllByRole('button', { name: /^Accept friend request from / })
    ).toHaveLength(1);
    const accept = screen.getByRole('button', {
      name: 'Accept friend request from @quinn',
    });
    accept.focus();
    fireEvent.click(accept);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText('@lee').closest('a'))
    );
    expect(screen.queryByTestId('friend-requests-count')).toBeNull();
    const cancel = screen.getByRole('button', {
      name: 'Cancel request to @lee',
    });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText('@sam').closest('a'))
    );
    expect(screen.queryByText('@lee')).toBeNull();
    expect(answers).toEqual(['accept quinn', 'cancel lee']);
    expect(opened).toEqual([]);
    fireEvent.click(screen.getByText('@sam'));
    expect(opened).toEqual(['sam']);
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel request to @sam' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('@sam')).toBeNull();
    if (size === PHONE) expect(screen.getByText('None')).toBeVisible();
  }
);

test.each([PHONE, DESKTOP])(
  'removing the final request returns the keyboard to the Friends list at %p',
  async (size) => {
    const { delayRemoval, setRecipients, answers } = renderFriends(
      size,
      [],
      ['lee']
    );
    delayRemoval();
    if (size === PHONE) fireEvent.click(phoneEntry());
    const cancel = screen.getByRole('button', {
      name: 'Cancel request to @lee',
    });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(answers).toEqual(['cancel lee']));
    expect(screen.getByText('@lee')).toBeVisible();
    setRecipients([]);
    flush();
    await waitFor(() =>
      expect(screen.getByRole('link', { name: '@casey' })).toHaveFocus()
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);

test.each([PHONE, DESKTOP])(
  'an empty Friends list offers Find friends after the final decline at %p',
  async (size) => {
    renderFriends(size, ['quinn'], [], []);
    if (size === PHONE) fireEvent.click(phoneEntry());
    const decline = screen.getByRole('button', {
      name: 'Decline friend request from @quinn',
    });
    decline.focus();
    fireEvent.click(decline);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Find friends' })).toHaveFocus()
    );
  }
);

test.each([PHONE, DESKTOP])(
  'outgoing requests page independently without answering a requester at %p',
  (size) => {
    const { answers, opened } = renderFriends(size, ASKERS, [
      'ada',
      'tom',
      'ray',
      'liv',
      'max',
    ]);
    if (size === PHONE) fireEvent.click(phoneEntry());
    expect(screen.queryByText('@max')).toBeNull();
    const more = screen.getByRole('button', {
      name: /Show more outgoing requests/,
    });
    more.focus();
    fireEvent.click(more);
    flush();
    expect(document.activeElement).toBe(screen.getByText('@max').closest('a'));
    expect(screen.getByText('5 outgoing requests shown')).toHaveAttribute(
      'aria-live',
      'polite'
    );
    expect(
      screen.getAllByRole('button', { name: /^Cancel request to / })
    ).toHaveLength(5);
    expect(screen.getByTestId('friend-requests-count')).toHaveTextContent('2');
    expect(answers).toEqual([]);
    expect(opened).toEqual([]);
  }
);

test('a delayed removal respects a keyboard move to a different requester', async () => {
  const { delayRemoval, setAskers, answers } = renderFriends(PHONE);
  delayRemoval();
  fireEvent.click(phoneEntry());
  const first = screen.getByRole('button', {
    name: 'Accept friend request from @quinn',
  });
  first.focus();
  fireEvent.click(first);
  await waitFor(() => expect(answers).toEqual(['accept quinn']));
  const next = screen.getByRole('button', {
    name: 'Decline friend request from @dana_r',
  });
  next.focus();
  setAskers(['dana_r']);
  flush();
  await Promise.resolve();
  expect(next).toHaveFocus();
});

test('a new request does not reopen the sheet after the last one was answered', () => {
  const { setAskers } = renderFriends(PHONE, ['quinn']);
  fireEvent.click(phoneEntry());
  expect(screen.getByText('@quinn')).toBeVisible();
  setAskers([]);
  flush();
  setAskers(['dana_r']);
  flush();
  expect(screen.queryByText('@dana_r')).toBeNull();
  fireEvent.click(phoneEntry());
  expect(screen.getByText('@dana_r')).toBeVisible();
});

// regression: friends-phone-hides-friend-requests
test.each([PHONE, DESKTOP])(
  'Friends counts every incoming request and offers both answers once at %p',
  (size) => {
    const { container, answers, opened } = renderFriends(size, ASKERS);
    if (size === PHONE) {
      const controls = container.querySelector(
        '[data-component="CollectionControls"]'
      );
      const entry = phoneEntry();
      expect(controls?.contains(entry)).toBe(true);
      expect(entry).toHaveTextContent('2');
      expect(screen.queryByRole('complementary')).toBeNull();
      expect(screen.queryByText('@quinn')).toBeNull();
      fireEvent.click(entry);
    } else {
      expect(
        screen.queryByRole('button', { name: /Friend requests/ })
      ).toBeNull();
      expect(
        screen.getByRole('heading', { name: /Friend requests/ })
      ).toHaveTextContent('2');
      expect(screen.getByRole('complementary')).toHaveTextContent('@quinn');
    }
    for (const id of ASKERS) {
      expect(screen.getByText(`@${id}`)).toBeVisible();
      for (const label of ['Accept', 'Decline']) {
        expect(
          screen.getByRole('button', {
            name: `${label} friend request from @${id}`,
          })
        ).toBeEnabled();
      }
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept friend request from @quinn' })
    );
    expect(screen.queryByText('@quinn')).toBeNull();
    expect(screen.getByText('1')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Decline friend request from @dana_r',
      })
    );
    expect(answers).toEqual(['accept quinn', 'decline dana_r']);
    expect(opened).toEqual([]);
    expect(screen.queryByText('@dana_r')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);

test('resizing Friends switches between the request sheet and the desktop column without duplicating rows', () => {
  const [width, setWidth] = createSignal(PHONE.width);
  const { opened } = renderFriends({
    get width() {
      return width();
    },
    height: PHONE.height,
  });
  fireEvent.click(phoneEntry());
  expect(screen.getByRole('dialog')).toHaveTextContent('@quinn');
  setWidth(DESKTOP.width);
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('complementary')).toHaveTextContent('@quinn');
  expect(screen.getAllByText('@quinn')).toHaveLength(1);
  setWidth(PHONE.width);
  flush();
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(screen.queryByText('@quinn')).toBeNull();
  fireEvent.click(phoneEntry());
  fireEvent.click(screen.getByText('@quinn'));
  expect(opened).toEqual(['quinn']);
});

test('the focused older request moves between the sheet and column exactly once', () => {
  const [width, resize] = createSignal(1023);
  const { answers, opened, unmount } = renderFriends(
    {
      get width() {
        return width();
      },
      height: 768,
    },
    OLDER_REQUESTS
  );
  fireEvent.click(phoneEntry());
  const more = screen.getByRole('button', { name: /Show more requests/ });
  more.focus();
  fireEvent.click(more);
  flush();
  const imani = () => screen.getByRole('link', { name: /@imani/ });
  expect(imani()).toHaveFocus();

  for (const next of [1024, 1023]) {
    resize(next);
    flush();
    expect(screen.getAllByText('@imani')).toHaveLength(1);
    expect(
      screen.getByRole(next === 1024 ? 'complementary' : 'dialog')
    ).toContainElement(imani());
    expect(screen.getByText('5 requests shown')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Show more requests/ })
    ).toBeNull();
    expect(imani()).toHaveFocus();
  }
  expect(answers).toEqual([]);
  expect(opened).toEqual([]);
  fireEvent.click(imani());
  expect(opened).toEqual(['imani']);
  unmount();

  renderFriends(PHONE, OLDER_REQUESTS);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(phoneEntry());
  expect(screen.queryByText('@imani')).toBeNull();
  expect(screen.getAllByText('Asked you')).toHaveLength(4);
});

test('rotating follows the chosen request action until focus leaves the list', () => {
  const [width, resize] = createSignal(1024);
  const { answers, opened } = renderFriends(
    {
      get width() {
        return width();
      },
      height: 768,
    },
    OLDER_REQUESTS,
    ['ada', 'tom', 'ray', 'liv', 'max']
  );
  fireEvent.click(
    screen.getByRole('button', { name: /Show more outgoing requests/ })
  );
  const cancel = () =>
    screen.getByRole('button', { name: 'Cancel request to @max' });
  cancel().focus();
  resize(1023);
  flush();
  expect(cancel()).toHaveFocus();
  expect(screen.getAllByText('@max')).toHaveLength(1);
  expect(screen.queryByText('@imani')).toBeNull();
  const decline = () =>
    screen.getByRole('button', { name: 'Decline friend request from @ren' });
  decline().focus();
  resize(1024);
  flush();
  expect(decline()).toHaveFocus();
  expect(screen.getAllByText('@max')).toHaveLength(1);
  screen.getByRole('link', { name: '@casey' }).focus();
  resize(1023);
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(answers).toEqual([]);
  expect(opened).toEqual([]);
});
