import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AdminDashboardScreenView } from '@product/observatory-client/admin-dashboard-screen-view';
import { tallyOnlineNow } from '@product/observatory-client/live-labels';
import { LiveWatchScreenView } from '@product/observatory-client/live-watch-screen-view';
import { OnlineNowScreenView } from '@product/observatory-client/online-now-screen-view';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const entry: OnlineNowEntry = {
  sessionId: 'session-a',
  username: '',
  accountId: 'account-a',
  avatarConfig: null,
  activity: 'browsing',
  game: null,
  place: 'sign-in-methods',
  heartbeatAtMs: 1000,
};

function mount(body: () => JSX.Element, width = 390, hasHistory = false) {
  const { clock, timers } = createHarnessClock();
  const router = {
    back: mock(),
    push: mock(),
    replace: mock(),
    canGoBack: () => hasHistory,
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width, height: 844 }} destination={router}>
        {body()}
      </TaskContext>
    </ClockProvider>
  ));
  return router;
}

test.each([true, false])(
  'a direct Administration visit can return to Spaces (denied %s)',
  async (denied) => {
    const signOut = mock();
    const router = mount(() => (
      <AdminDashboardScreenView
        denial={
          denied
            ? {
                subject: 'permission',
                title: 'This page is for our team',
                body: 'Everything else in the app is still open to you.',
                dataSet: { testid: 'administration-denied' },
              }
            : undefined
        }
        onSignOut={signOut}
      />
    ));
    fireEvent.click(screen.getByTestId('nav-back'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(router.back).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  }
);

test('Administration goes back to the previous screen when there is one', async () => {
  const router = mount(
    () => <AdminDashboardScreenView onSignOut={mock()} />,
    320,
    true
  );
  fireEvent.click(screen.getByTestId('nav-back'));
  await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
  expect(router.replace).not.toHaveBeenCalled();
});

test('a requested update keeps the last known place until a newer report arrives', async () => {
  const status = Promise.withResolvers<boolean>();
  const retry = mock(() => status.promise);
  const [report, setReport] = createSignal(entry);
  mount(() => (
    <LiveWatchScreenView
      state={{ kind: 'watching', entry: report() }}
      onRetry={retry}
      onBack={mock()}
    />
  ));
  expect(screen.getByText(/Last report at/).isConnected).toBe(true);
  const request = screen.getByRole('button', { name: 'Request update' });
  request.click();
  await screen.findByText('Requesting an update…');
  request.click();
  status.resolve(true);
  const response = await screen.findByText(
    'Request sent. No newer report yet.'
  );
  expect(response.closest('[aria-live="polite"]')).not.toBeNull();
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('live-watch-place').textContent).toBe(
    'Sign-in methods'
  );
  setReport({
    ...entry,
    heartbeatAtMs: entry.heartbeatAtMs + 1_000,
    place: 'settings',
  });
  await screen.findByText('New report received.');
  expect(screen.getByTestId('live-watch-place').textContent).toBe('Settings');
});

test('a failed request can be sent again without losing the last report', async () => {
  const retry = mock(async () => false);
  mount(() => (
    <LiveWatchScreenView
      state={{ kind: 'watching', entry }}
      onRetry={retry}
      onBack={mock()}
    />
  ));
  const request = screen.getByRole('button', { name: 'Request update' });
  request.click();
  await screen.findByText('Couldn’t request an update. Try again.');
  expect(screen.getByTestId('live-watch-place').textContent).toBe(
    'Sign-in methods'
  );
  request.click();
  expect(retry).toHaveBeenCalledTimes(2);
});

test('live activity keeps its session visible with a retry when a refresh fails', () => {
  const retry = mock();
  const stop = mock();
  mount(() => (
    <LiveWatchScreenView
      state={{ kind: 'watching', entry, stale: true }}
      onRetry={retry}
      onBack={stop}
    />
  ));
  expect(screen.getByTestId('live-watch-name').textContent).toBe('Unnamed');
  expect(screen.getByTestId('live-watch-place').textContent).toBe(
    'Sign-in methods'
  );
  expect(screen.getByText('This may be out of date').isConnected).toBe(true);
  expect(screen.queryByRole('button', { name: 'Request update' })).toBeNull();
  screen.getByRole('button', { name: 'Try again' }).click();
  expect(retry).toHaveBeenCalledTimes(1);
  screen.getByRole('button', { name: 'Stop watching' }).click();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('permission denial replaces even a retained live activity and its controls', () => {
  mount(() => (
    <LiveWatchScreenView
      state={{ kind: 'watching', entry, stale: true }}
      denial={{
        subject: 'permission',
        title: 'This page is for our team',
        body: 'Everything else in the app is still open to you.',
        dataSet: { testid: 'observatory-watch-denied', reason: 'not_granted' },
      }}
      onRetry={mock()}
      onBack={mock()}
    />
  ));
  expect(screen.getByText('This page is for our team').isConnected).toBe(true);
  expect(screen.queryByText('Sign-in methods')).toBeNull();
  expect(screen.queryByTestId('live-watch-name')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Stop watching' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Request update' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('an ended session without a username announces a complete message and offers a way back', () => {
  const back = mock();
  mount(() => (
    <LiveWatchScreenView
      state={{ kind: 'offline', username: '' }}
      onRetry={mock()}
      onBack={back}
    />
  ));
  expect(screen.getByTestId('live-watch-ended').textContent).toContain(
    'This session has ended'
  );
  expect(
    screen.getByText('This session has ended').closest('[role="status"]')
  ).not.toBeNull();
  screen.getByRole('button', { name: 'Back to Online now' }).click();
  expect(back).toHaveBeenCalledTimes(1);
});

function showList(
  canWatch: boolean,
  width: number,
  search = '',
  entries: readonly OnlineNowEntry[] = [entry]
) {
  const watch = mock();
  mount(
    () => (
      <OnlineNowScreenView
        entries={entries}
        search={search}
        canWatch={canWatch}
        loading={false}
        failed={false}
        onSearchChange={mock()}
        onWatch={watch}
        onRetry={mock()}
      />
    ),
    width
  );
  return watch;
}

test('the displayed fallback name is searchable and identifies the keyboard action', () => {
  const watch = showList(true, 1440, 'unnamed');
  const row = screen.getByRole('row', { name: 'Watch Unnamed live' });
  row.focus();
  fireEvent.keyDown(row, { key: 'Enter' });
  expect(watch).toHaveBeenCalledWith(entry.sessionId);
});

test('a phone viewer can read public activity without a watch control', () => {
  const watch = showList(false, 390);
  screen.getByText('Unnamed').click();
  expect(screen.queryByRole('button', { name: /Watch/ })).toBeNull();
  expect(watch).not.toHaveBeenCalled();
});

const avery: OnlineNowEntry = { ...entry, username: 'Avery' };
const tablet: OnlineNowEntry = {
  ...avery,
  sessionId: 'session-b',
  place: 'settings',
};

test('the Observatory counts accounts once overall and once per activity', () => {
  expect(
    tallyOnlineNow([
      { ...avery, activity: 'playing' },
      { ...tablet, activity: 'playing' },
      {
        ...entry,
        sessionId: 'session-c',
        accountId: 'account-b',
        activity: 'looking',
      },
      {
        ...entry,
        sessionId: 'session-d',
        accountId: 'account-b',
        activity: 'looking',
      },
      { ...entry, sessionId: 'session-e', accountId: 'account-c' },
    ])
  ).toEqual({ total: 3, playing: 1, looking: 1 });
});

test('unnamed people keep distinct watch actions when a refresh reorders their sessions', () => {
  const other = { ...entry, sessionId: 'session-b', accountId: 'account-b' };
  const [entries, setEntries] = createSignal([entry, other]);
  const watch = mock();
  mount(() => (
    <OnlineNowScreenView
      entries={entries()}
      search=""
      canWatch
      loading={false}
      failed={false}
      onSearchChange={mock()}
      onWatch={watch}
      onRetry={mock()}
    />
  ));
  const first = () =>
    screen.getByRole('button', {
      name: /^Watch Unnamed live · Sign-in methods \(1 of 2\)/,
    });
  expect(screen.getByText(/^2 people online now/).isConnected).toBe(true);
  first().click();
  setEntries([other, entry]);
  flush();
  first().click();
  setEntries([other]);
  flush();
  const remaining = screen.getByRole('button', { name: /^Watch Unnamed live/ });
  expect(remaining.getAttribute('aria-label')).toBe('Watch Unnamed live');
  remaining.click();
  expect(watch.mock.calls).toEqual([
    ['session-a'],
    ['session-a'],
    ['session-b'],
  ]);
});

for (const width of [390, 1440]) {
  const role = width === 390 ? 'button' : 'row';
  test(`one person on two devices has two distinct live actions at ${width}px`, () => {
    const watch = showList(true, width, '', [avery, tablet]);
    expect(screen.getByText(/^1 person online now/).isConnected).toBe(true);
    const first = screen.getByRole(role, {
      name: /^Watch Avery live · Sign-in methods/,
    });
    const second = screen.getByRole(role, {
      name: /^Watch Avery live · Settings/,
    });
    expect(screen.getByTestId('online-now-row-session-a').contains(first)).toBe(
      true
    );
    expect(
      screen.getByTestId('online-now-row-session-b').contains(second)
    ).toBe(true);
    first.click();
    second.click();
    expect(watch.mock.calls).toEqual([['session-a'], ['session-b']]);
  });

  test(`search counts people and distinguishes same-place sessions at ${width}px`, () => {
    const watch = showList(true, width, 'aver', [
      tablet,
      { ...avery, place: 'settings' },
      { ...entry, accountId: 'other', sessionId: 'session-c' },
    ]);
    expect(
      screen.getByText('1 of 2 online now matches “aver”').isConnected
    ).toBe(true);
    screen
      .getByRole(role, { name: /^Watch Avery live · Settings \(1 of 2\)/ })
      .click();
    screen
      .getByRole(role, { name: /^Watch Avery live · Settings \(2 of 2\)/ })
      .click();
    expect(watch.mock.calls).toEqual([['session-a'], ['session-b']]);
  });
}
