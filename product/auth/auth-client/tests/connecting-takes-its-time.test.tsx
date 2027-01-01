import { afterEach, expect, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SignInMethodsSection } from '@product/auth-client/sign-in-methods-section';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const STANDS_STILL = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

const LINKED = (['email', 'google'] as const).map((provider) => ({
  provider,
  email: 'ada@example.test',
  emailVerified: true,
  isPrivateEmail: false,
  emailForwarding: true,
}));

function theBrowserAsksWhetherToLeave(): boolean {
  const Event = eventConstructor(window);
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

async function turns(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  flush();
}

function openSignInMethods(removing: SignInMethodId | null) {
  const { clock, timers } = createHarnessClock();
  const provider = Promise.withResolvers<undefined>();
  const asWorkBegins: boolean[] = [];
  const work = async () => {
    await Promise.resolve();
    asWorkBegins.push(theBrowserAsksWhetherToLeave());
    await provider.promise;
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        scope="conversation"
        viewport={{ width: 390, height: 844 }}
        destination={STANDS_STILL}
      >
        <SignInMethodsSection
          methods={{
            status: 'ready',
            syncFailed: false,
            passkeysOffered: false,
            identities: LINKED,
            providers: ['google', 'apple'],
          }}
          removing={removing}
          onRefresh={() => Promise.resolve()}
          onConnect={work}
          onConnectPasskey={work}
          onRenewRecoveryCode={work}
          onRemove={() => undefined}
          onCancelRemove={() => undefined}
          onConfirmRemove={work}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const pass = async (ms: number) => {
    clock.advance(ms);
    await turns();
  };
  return { asWorkBegins, provider, pass };
}

// regression: connecting-a-sign-in-method-asked-to-leave-the-site
test('connecting takes the person to the provider without the browser asking whether to leave', async () => {
  const { asWorkBegins } = openSignInMethods(null);
  fireEvent.click(screen.getByTestId(Handles.accountLinkProvider('apple')));
  await turns();
  expect(asWorkBegins).toEqual([false]);
  expect(theBrowserAsksWhetherToLeave()).toBe(false);
});

test('taking a method away is not left behind unasked', async () => {
  const { asWorkBegins } = openSignInMethods('google');
  fireEvent.click(screen.getByTestId(Handles.accountUnlinkConfirm));
  await turns();
  expect(asWorkBegins).toEqual([true]);
});

test('somebody may take ten minutes at the provider before anything is called unanswered', async () => {
  const { pass } = openSignInMethods(null);
  const connect = screen.getByTestId(Handles.accountLinkProvider('apple'));
  fireEvent.click(connect);
  await pass(600_000);
  expect(connect.textContent).toContain('Connecting');
  expect(screen.queryByTestId('toast')).toBeNull();
});
