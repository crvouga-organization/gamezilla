import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { PasskeyRefusedError } from '@platform/sign-in-shared/passkey-client';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  SignInMethodsSection,
  type SignInMethodsView,
} from '@product/auth-client/sign-in-methods-section';
import { Handles } from '@product/test-ids-shared/handles';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const GOOGLE = {
  provider: 'google',
  email: 'avery@example.test',
  emailVerified: true,
  isPrivateEmail: false,
  emailForwarding: true,
} as const;

const APPLE = {
  ...GOOGLE,
  provider: 'apple',
  email: 'other@example.test',
} as const;

function mount(patch: Partial<SignInMethodsView>, refusal?: Error) {
  const time = createHarnessClock();
  const [methods, setMethods] = createSignal<SignInMethodsView>({
    status: 'ready',
    syncFailed: false,
    identities: [GOOGLE],
    providers: ['google', 'apple'],
    passkeysOffered: true,
    ...patch,
  });
  const connect = mock(async () => {
    if (refusal) throw refusal;
  });
  const refreshed = Promise.withResolvers<void>();
  const refresh = mock(async () => {
    await refreshed.promise;
    setMethods((current) => ({
      ...current,
      syncFailed: false,
      identities: [GOOGLE, APPLE],
    }));
  });
  const remove = mock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 320, height: 568 }}>
        <SignInMethodsSection
          methods={methods()}
          removing={null}
          onRefresh={refresh}
          onConnect={connect}
          onRemove={remove}
          onConnectPasskey={connect}
          onRenewRecoveryCode={connect}
          onCancelRemove={() => undefined}
          onConfirmRemove={remove}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const sync = (identities: SignInMethodsView['identities']) => {
    setMethods({ ...methods(), identities });
    flush();
  };
  return { connect, refresh, refreshed, remove, sync };
}

function expectNoChanges() {
  expect(screen.queryByText('Not connected')).toBeNull();
  expect(screen.queryByText('Only sign-in')).toBeNull();
  expect(screen.queryByText(/removing this one|Removing a method/)).toBeNull();
  expect(
    screen.queryByRole('button', {
      name: /^Connect$|Remove .* sign-in|Get a new code/,
    })
  ).toBeNull();
}

test.each([true, false])(
  'loading with providers known = %p announces one check and gives no removal advice',
  (known) => {
    mount({
      status: 'loading',
      identities: [],
      providers: known ? ['google', 'apple'] : [],
    });
    expectNoChanges();
    const panel = within(screen.getByTestId(Handles.accountSignInMethods));
    expect(panel.getByRole('status')).toHaveTextContent(
      'Checking sign-in methods…'
    );
    expect(panel.getAllByText(/checking|loading/i)).toHaveLength(1);
    expect(panel.queryByText(/Passkey|Google|Apple/)).toBeNull();
  }
);

test('no known methods before the first sync offers a read, including on a passkey device', () => {
  const { refresh } = mount({
    syncFailed: true,
    identities: [],
    providers: [],
  });
  expectNoChanges();
  expect(screen.getByText(/Sign-in methods unavailable/)).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Refresh sign-in methods' })
  );
  expect(refresh).toHaveBeenCalledTimes(1);
});

test('cached methods keep their addresses and withhold changes until refreshed', async () => {
  const { refreshed, refresh, connect } = mount({ syncFailed: true });
  expectNoChanges();
  expect(screen.getByText(GOOGLE.email)).toBeTruthy();
  const check = screen.getByRole('button', { name: 'Refresh sign-in methods' });
  const title = screen.getByRole('heading', { name: 'Sign-in methods' });
  // A full action beside the label leaves only a few letters per line in
  // the desktop heading column at enlarged type.
  expect(title.parentElement).not.toContainElement(check);
  check.focus();
  fireEvent.click(check);
  flush();
  expectNoChanges();
  refreshed.resolve();
  await waitFor(() => expect(screen.getByText(APPLE.email)).toBeTruthy());
  expect(
    screen.getByRole('heading', { name: 'Sign-in methods' })
  ).toHaveFocus();
  expect(
    screen.getByTestId(Handles.accountUnlinkProvider('apple'))
  ).toBeEnabled();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(connect).not.toHaveBeenCalled();
});

test('a known empty list can offer a method without referring to an existing one', () => {
  mount({ identities: [] });
  expect(
    screen.getByTestId(Handles.accountLinkProvider('apple'))
  ).toBeEnabled();
  expect(screen.queryByText(/removing this one|Removing a method/)).toBeNull();
});

test('an existing provider requires a fresh list before another connection', async () => {
  const { connect, refresh, refreshed, remove } = mount(
    {},
    new AuthFlowError('provider_already_linked')
  );
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Apple is already connected to this account');
  expect(screen.getAllByText(/Apple is already connected/)).toHaveLength(1);
  expect(
    screen.getByTestId(Handles.accountSignInMethod('apple')).contains(alert)
  ).toBe(true);
  expect(alert).not.toHaveTextContent(
    /reach Apple|different account|Remove it first|Try again/
  );
  expect(
    screen.getByTestId(Handles.accountSignInMethod('apple'))
  ).toHaveTextContent('Apple');
  expectNoChanges();
  const check = screen.getByRole('button', { name: 'Refresh sign-in methods' });
  check.focus();
  fireEvent.click(check);
  flush();
  expect(refresh).toHaveBeenCalledTimes(1);
  expectNoChanges();
  expect(alert).toBeInTheDocument();
  refreshed.resolve();
  await waitFor(() => expect(screen.getByText(APPLE.email)).toBeTruthy());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/already connected/)).toBeNull();
  expect(
    screen.getByRole('heading', { name: 'Sign-in methods' })
  ).toHaveFocus();
  expect(connect).toHaveBeenCalledTimes(1);
  expect(connect).toHaveBeenCalledWith('apple');
  expect(remove).not.toHaveBeenCalled();
});

test('an identity on another account is not a provider duplicate or a network retry', async () => {
  const { connect, remove } = mount(
    {},
    new AuthFlowError('identity_already_linked')
  );
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('already signs in to a different account');
  expect(screen.getAllByText(/already signs in/)).toHaveLength(1);
  expect(alert).not.toHaveTextContent(
    /reach Apple|already connected to this account|Try again/
  );
  expect(connect).toHaveBeenCalledTimes(1);
  expect(remove).not.toHaveBeenCalled();
});

test('a peer connecting Apple during consent leaves one Apple row and keeps the refusal visible', async () => {
  const { sync } = mount({}, new AuthFlowError('provider_already_linked'));
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  sync([GOOGLE, APPLE]);
  await screen.findByRole('alert');
  const apple = screen.getByTestId(Handles.accountSignInMethod('apple'));
  expect(apple).toHaveTextContent(APPLE.email);
  expect(apple).toHaveTextContent('Apple is already connected to this account');
  expect(within(apple).getByRole('alert')).toBe(screen.getByRole('alert'));
  expectNoChanges();
});

test('an arriving Apple identity updates the same alert until the explicit check finishes', async () => {
  const { sync, refresh, refreshed, connect } = mount(
    {},
    new AuthFlowError('provider_already_linked')
  );
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  const alert = await screen.findByRole('alert');
  const check = screen.getByRole('button', { name: 'Refresh sign-in methods' });
  expect(check).toHaveFocus();
  fireEvent.click(check);
  sync([APPLE, GOOGLE]);
  expect(screen.getByText(APPLE.email)).toBeTruthy();
  expect(screen.getByRole('alert')).toBe(alert);
  sync([GOOGLE, { ...APPLE }]);
  expect(screen.getByRole('alert')).toBe(alert);
  expectNoChanges();
  refreshed.resolve();
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(connect).toHaveBeenCalledTimes(1);
});

test('unrelated sync and a failed check cannot replay consent or dismiss a conflict', async () => {
  const { sync, connect, refresh, refreshed } = mount(
    {},
    new AuthFlowError('identity_already_linked')
  );
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  await screen.findByRole('alert');
  sync([{ ...GOOGLE, email: 'updated@example.test' }]);
  expectNoChanges();
  const check = () =>
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Refresh sign-in methods',
      })
    );
  refresh.mockRejectedValueOnce(new HttpNetworkError('offline'));
  check();
  await screen.findByText("Couldn't refresh sign-in methods.");
  expect(
    screen.getByRole('button', { name: 'Refresh sign-in methods' })
  ).toHaveFocus();
  expect(
    screen.getByTestId(Handles.accountSignInMethod('apple'))
  ).toHaveTextContent('different account');
  expectNoChanges();
  check();
  refreshed.resolve();
  await waitFor(() => expect(screen.getByText(APPLE.email)).toBeTruthy());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/different account/)).toBeNull();
  expect(connect).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(2);
});

test('a saved private address with forwarding off stays private while checking', () => {
  mount({
    syncFailed: true,
    identities: [{ ...APPLE, isPrivateEmail: true, emailForwarding: false }],
  });
  expect(screen.queryByText(APPLE.email)).toBeNull();
  expect(screen.getByText('Hidden email · forwarding is off')).toBeTruthy();
  expectNoChanges();
});

test('cancelling a provider does not suggest a network retry or another account', async () => {
  mount({}, new AuthFlowError('cancelled'));
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('cancelled');
  expect(alert).not.toHaveTextContent(
    /reach Apple|different account|Try again/
  );
  expect(
    screen.getByTestId(Handles.accountLinkProvider('apple'))
  ).toBeEnabled();
});

test('when the browser refuses a passkey it does not offer a network retry', async () => {
  mount({}, new PasskeyRefusedError('unavailable'));
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('passkey')));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("Passkeys don't work in this browser");
  expect(alert).not.toHaveTextContent(/reach Passkey|Try again/);
});

test('a connection failure keeps the original provider for an explicit retry', async () => {
  const { connect } = mount({}, new HttpNetworkError('offline'));
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("Couldn't reach Apple");
  fireEvent.click(screen.getByText('Try again'));
  await waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
  expect(connect).toHaveBeenLastCalledWith('apple');
});
