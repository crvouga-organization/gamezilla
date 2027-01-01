import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PasskeyAttempt } from '@platform/sign-in-shared/passkey-client';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import { SignInModalBody } from '@product/auth-client/sign-in-modal-body';
import { PasskeyLabelProvider } from '@product/auth-passkey-client/passkey-label-context';
import { usePasskeyAttempts } from '@product/auth-passkey-client/use-passkey-attempts';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount() {
  const time = createHarnessClock();
  const [loading, setLoading] = createSignal(true);
  const attempts: PasskeyAttempt[] = [];
  function Choices() {
    const passkeys = usePasskeyAttempts({
      playerId: () => 'guest',
      start: (run) => run(),
      passkeys: {
        attempt: async (attempt) => {
          attempts.push(attempt);
        },
        unsavedRecoveryCode: {
          getSnapshot: () => null,
          subscribe: () => () => undefined,
          publish: () => undefined,
        },
      },
    });
    return (
      <SignInModalBody
        methodsLoading={loading()}
        providers={loading() ? [] : ['google', 'apple']}
        signInUnavailableReason={null}
        passkeys={passkeys.choices}
        onPress={() => undefined}
        onContinueWithEmail={() => undefined}
      />
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="application" viewport={{ width: 320, height: 700 }}>
        <SignInCapabilitiesProvider
          value={{
            google: true,
            apple: true,
            email: true,
            get ready() {
              return !loading();
            },
          }}
        >
          <PasskeyLabelProvider value={() => () => 'GuestOrca'}>
            <Choices />
          </PasskeyLabelProvider>
        </SignInCapabilitiesProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { attempts, setLoading };
}

test('returning with a passkey comes first and only creation uses the guest name', () => {
  const { attempts, setLoading } = mount();
  const signIn = screen.getByTestId(Handles.authPasskeySignIn);
  const create = screen.getByTestId(Handles.authPasskeyCreate);
  const buttons = () =>
    screen.getAllByRole('button').map((button) => button.dataset['testid']);
  expect(signIn).toHaveAccessibleName('Use a saved passkey to sign in');
  expect(create).toHaveAccessibleName('Create account with a passkey');
  expect(signIn).toHaveAttribute('data-variant', 'solid');
  expect(create).toHaveAttribute('data-variant', 'outline');
  expect(buttons()).toEqual([
    Handles.authPasskeySignIn,
    Handles.authMethodEmail,
    Handles.authPasskeyCreate,
  ]);
  setLoading(false);
  flush();
  expect(buttons()).toEqual([
    Handles.authPasskeySignIn,
    Handles.authMethodEmail,
    Handles.authMethodGoogle,
    Handles.authMethodApple,
    Handles.authPasskeyCreate,
  ]);
  expect(screen.getByText(/Your guest progress is kept only/)).toBeTruthy();
  expect(attempts).toEqual([]);
  fireEvent.click(signIn);
  expect(attempts).toEqual([{ purpose: 'sign-in' }]);
  fireEvent.click(create);
  expect(attempts).toEqual([
    { purpose: 'sign-in' },
    { purpose: 'create', name: 'GuestOrca' },
  ]);
});
