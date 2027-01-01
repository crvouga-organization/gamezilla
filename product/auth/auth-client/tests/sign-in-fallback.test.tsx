import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import { SignInModalBody } from '@product/auth-client/sign-in-modal-body';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(providers: readonly OauthProviderId[], email = false) {
  const time = createHarnessClock();
  const [loading, setLoading] = createSignal(true);
  const actions: string[] = [];
  const copyAccountLink = mock(async () => {
    actions.push('copy');
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 320, height: 700 }}>
        <SignInCapabilitiesProvider
          value={{
            google: providers.includes('google'),
            apple: providers.includes('apple'),
            email,
            get ready() {
              return !loading();
            },
            copyAccountLink,
          }}
        >
          <SignInModalBody
            methodsLoading={loading()}
            providers={providers}
            signInUnavailableReason={null}
            passkeys={null}
            onPress={(provider) => actions.push(provider)}
            onContinueWithEmail={() => actions.push('email')}
          />
        </SignInCapabilitiesProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const help = screen.getByTestId(Handles.authPasskeyElsewhere);
  expect(help).not.toHaveTextContent(/Google|Apple|connect/i);
  setLoading(false);
  flush();
  return { help, actions, copyAccountLink, clock: time.clock };
}

test('a player with only a passkey can copy the website link and come back with Apple', async () => {
  const { help, actions } = mount(['apple']);
  expect(help).toHaveTextContent(/connect Apple/);
  expect(help).toHaveTextContent(/return here/i);
  expect(help).not.toHaveTextContent(/Google/);
  expect(screen.queryByTestId(Handles.authPasskeySignIn)).toBeNull();
  expect(screen.queryByTestId(Handles.authRecoveryCodeUse)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy website link' }));
  const copied = await screen.findByText('Link copied');
  expect(copied.closest('[data-component="ToastStack"]')).toBeNull();
  expect(actions).toEqual(['copy']);
  fireEvent.click(screen.getByTestId(Handles.authMethodApple));
  expect(actions).toEqual(['copy', 'apple']);
});

test('email alone cannot be connected to a passkey account from Account', () => {
  const { help, actions } = mount([], true);
  expect(help).not.toHaveTextContent(/Google|Apple|connect/i);
  expect(help).toHaveTextContent(/already linked/);
  fireEvent.click(screen.getByTestId(Handles.authMethodEmail));
  expect(actions).toEqual(['email']);
});

test('a blocked clipboard leaves the instructions and sign-in choices usable', async () => {
  const { help, actions, copyAccountLink } = mount(['google']);
  copyAccountLink.mockRejectedValueOnce(new Error('Clipboard unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'Copy website link' }));
  const failure = await screen.findByRole('button', {
    name: 'Copy failed. Retry',
  });
  expect(failure.closest('[data-component="ToastStack"]')).toBeNull();
  expect(screen.queryByText('Link copied')).toBeNull();
  expect(help).toHaveTextContent('connect Google');
  expect(help).toHaveTextContent('Open the website');
  fireEvent.click(failure);
  expect(await screen.findByText('Link copied')).toBeTruthy();
  expect(screen.queryByText('Copy failed. Retry')).toBeNull();
  expect(copyAccountLink).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByTestId(Handles.authMethodGoogle));
  expect(actions).toEqual(['copy', 'google']);
});

test('waiting for clipboard permission never puts a notice over the exit', async () => {
  const { copyAccountLink, clock } = mount(['google']);
  const permission = Promise.withResolvers<void>();
  copyAccountLink.mockReturnValueOnce(permission.promise);
  fireEvent.click(screen.getByRole('button', { name: 'Copy website link' }));
  clock.advance(60_000);
  flush();
  expect(screen.queryByText('Not confirmed yet')).toBeNull();
  expect(screen.queryByText('Link copied')).toBeNull();
  permission.reject(new Error('Permission declined'));
  const retry = await screen.findByRole('button', {
    name: 'Copy failed. Retry',
  });
  expect(retry).toBeEnabled();
  fireEvent.click(retry);
  expect(await screen.findByText('Link copied')).toBeTruthy();
  expect(copyAccountLink).toHaveBeenCalledTimes(2);
});
