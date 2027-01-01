import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { AccountScreenView } from '@product/auth-client/account-screen-view';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function mountAccount(
  syncFailed = false,
  signedIn = true,
  permissions = { canExportData: true, canDeleteAccount: true }
) {
  const harness = createHarnessClock();
  const navigate = mock((_href: string) => undefined);
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext viewport={{ width: 1440, height: 900 }} destination={router}>
        <AccountScreenView
          signedIn={signedIn}
          canExportData={permissions.canExportData}
          canDeleteAccount={permissions.canDeleteAccount}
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
          onOpenPrivacy={navigate}
          onOpenDeletion={navigate}
          onSignIn={() => undefined}
          onSignOut={() => undefined}
          onRefreshMethods={() => Promise.resolve()}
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
  return navigate;
}

function rowText(testid: string): string {
  return screen.getByTestId(testid).textContent ?? '';
}

test('the two Account links open their own reviews and keep Account as their parent', () => {
  const navigate = mountAccount();
  expect(screen.getByTestId(Handles.accountDevices)).toHaveAttribute(
    'href',
    '/more/account/devices'
  );
  for (const [id, task] of [
    ['account-privacy', 'export'],
    ['account-delete', 'delete'],
  ] as const) {
    const link = screen.getByTestId(id);
    const href = `/profile/privacy?task=${task}&from=account`;
    expect(link).toHaveAttribute('href', href);
    fireEvent.click(link);
    expect(navigate).toHaveBeenLastCalledWith(href);
  }
  expect(navigate).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId(Handles.accountSignOut).tagName).toBe('BUTTON');
});

test('a guest opens a sign-in dialog from Devices and sees no private links', () => {
  mountAccount(false, false);
  expect(screen.getByTestId(Handles.accountDevices).tagName).toBe('BUTTON');
  expect(screen.queryByTestId('account-privacy')).toBeNull();
  expect(screen.queryByTestId('account-delete')).toBeNull();
  expect(screen.queryByTestId(Handles.accountSignInMethods)).toBeNull();
});

test.each([
  { canExportData: false, canDeleteAccount: false },
  { canExportData: true, canDeleteAccount: false },
  { canExportData: false, canDeleteAccount: true },
])(
  'method recovery keeps the independent data permissions %p',
  (permissions) => {
    mountAccount(true, true, permissions);
    expect(
      screen.getByRole('button', { name: 'Refresh sign-in methods' })
    ).toBeEnabled();
    expect(!!screen.queryByTestId('account-privacy')).toBe(
      permissions.canExportData
    );
    expect(!!screen.queryByTestId('account-delete')).toBe(
      permissions.canDeleteAccount
    );
  }
);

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

test('the cache warning stays below Security and before the affected methods and account data links', () => {
  mountAccount(true);
  const warning = screen.getByText(/methods may be out of date/);
  const methods = screen.getByTestId(Handles.accountSignInMethods);
  expect(methods.contains(warning)).toBe(true);
  expect(
    screen
      .getByTestId(Handles.accountSignOut)
      .compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  for (const id of [
    Handles.accountSignInMethod('google'),
    'account-privacy',
    'account-delete',
  ]) {
    const control = screen.getByTestId(id);
    expect(
      warning.compareDocumentPosition(control) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  }
});
