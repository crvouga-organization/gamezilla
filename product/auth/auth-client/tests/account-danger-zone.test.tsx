import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AccountScreenView } from '@product/auth-client/account-screen-view';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function mountAccount(syncFailed = false, signedIn = true): void {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext viewport={{ width: 1440, height: 900 }} destination={router}>
        <AccountScreenView
          signedIn={signedIn}
          canExportData
          canDeleteAccount
          methods={{
            status: 'ready',
            syncFailed,
            identities: [
              {
                provider: 'google',
                email: 'avery@example.com',
                emailVerified: true,
                isPrivateEmail: false,
                emailForwarding: true,
              },
            ],
            providers: ['google'],
            passkeysOffered: false,
          }}
          removingMethod={null}
          signingOutEverywhere={false}
          onOpenDevices={() => undefined}
          onOpenPrivacy={() => undefined}
          onOpenDeletion={() => undefined}
          onSignIn={() => undefined}
          onSignOut={() => undefined}
          onConnectMethod={() => Promise.resolve()}
          onRemoveMethod={() => undefined}
          onConnectPasskey={() => Promise.resolve()}
          onRenewRecoveryCode={() => Promise.resolve()}
          onCancelRemoveMethod={() => undefined}
          onConfirmRemoveMethod={() => Promise.resolve()}
          onSignOutEverywhere={() => undefined}
          onCancelSignOutEverywhere={() => undefined}
          onConfirmSignOutEverywhere={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

function rowText(testid: string): string {
  return screen.getByTestId(testid).textContent ?? '';
}

test('devices and the privacy review are destinations, sign-out is an action', () => {
  mountAccount();
  expect(screen.getByTestId(Handles.accountDevices)).toHaveAttribute(
    'href',
    '/more/account/devices'
  );
  for (const id of ['account-privacy', 'account-delete']) {
    expect(screen.getByTestId(id)).toHaveAttribute('href', '/profile/privacy');
  }
  expect(screen.getByTestId(Handles.accountSignOut).tagName).toBe('BUTTON');
});

test('a guest opens a sign-in dialog from Devices and sees no private links', () => {
  mountAccount(false, false);
  expect(screen.getByTestId(Handles.accountDevices).tagName).toBe('BUTTON');
  expect(screen.queryByTestId('account-privacy')).toBeNull();
  expect(screen.queryByTestId('account-delete')).toBeNull();
});

// regression: account-danger-zone-outweighs-routine
test('each danger zone choice is one line, with no caption under it', () => {
  mountAccount();
  expect(rowText(Handles.accountSignOutEverywhere)).toBe(
    'Sign out of all devices'
  );
  expect(rowText('account-delete')).toBe('Delete account');
});

// regression: account-section-copy-vague
test('the section copy says what each section holds, concretely', () => {
  mountAccount();
  expect(screen.queryByText('Each asks first')).toBeNull();
  expect(screen.queryByText('A copy of what you have here')).toBeNull();
  expect(
    screen.getByText('Removes your account for good; you confirm first')
  ).toBeTruthy();
  expect(
    screen.getByText(
      'A copy of your profile, friends, progress and preferences'
    )
  ).toBeTruthy();
});

// regression: sign-out-everywhere-styled-as-deletion
test('signing out everywhere sits with Security in neutral ink; only deletion is a danger', () => {
  mountAccount();
  const everywhere = screen.getByTestId(Handles.accountSignOutEverywhere);
  const devices = screen.getByTestId(Handles.accountDevices);
  expect(everywhere.closest('[data-component="MenuSection"]')).toBe(
    devices.closest('[data-component="MenuSection"]')
  );
  expect(everywhere.querySelector('.text-destructive')).toBeNull();
  expect(
    screen.getByTestId('account-delete').querySelector('.text-destructive')
  ).not.toBeNull();
  expect(
    screen
      .getByTestId('account-delete')
      .closest('[data-component="MenuSection"]')
  ).not.toBe(devices.closest('[data-component="MenuSection"]'));
});

test('a late sync warning follows the account controls so their targets stay put', () => {
  mountAccount(true);
  const warning = screen.getByText(/your sign-in methods may be missing/);
  for (const id of [
    Handles.accountSignInMethods,
    Handles.accountSignOut,
    'account-delete',
  ]) {
    const control = screen.getByTestId(id);
    expect(
      control.compareDocumentPosition(warning) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  }
});
