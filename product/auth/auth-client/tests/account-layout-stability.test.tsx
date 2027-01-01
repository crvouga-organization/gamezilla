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

function mountAccount(status: 'loading' | 'ready'): void {
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext viewport={{ width: 390, height: 757 }} destination={router}>
        <AccountScreenView
          signedIn
          canExportData
          canDeleteAccount
          methods={{
            status,
            syncFailed: false,
            identities: [],
            providers: status === 'ready' ? ['google'] : [],
            passkeysOffered: false,
          }}
          removingMethod={null}
          signingOutEverywhere={false}
          onOpenDevices={() => undefined}
          onOpenPrivacy={() => undefined}
          onOpenDeletion={() => undefined}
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
}

// regression: account-security-shifts-when-sign-in-methods-arrive
for (const status of ['loading', 'ready'] as const) {
  test(`Sign out sits above the sign-in methods block while it is ${status}`, () => {
    mountAccount(status);
    const signOut = screen.getByTestId(Handles.accountSignOut);
    const methods = screen.getByTestId(Handles.accountSignInMethods);
    expect(
      signOut.compareDocumentPosition(methods) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
}

test('nothing below the sign-in methods block exists until the methods are known', () => {
  mountAccount('loading');
  expect(screen.queryByTestId('account-privacy')).toBeNull();
  expect(screen.queryByTestId('account-delete')).toBeNull();
});
