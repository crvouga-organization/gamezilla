import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { privacyRoute } from '@product/account-privacy-client/privacy-route';
import { PrivacyScreenLayout } from '@product/account-privacy-client/privacy-screen-layout';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function mount(
  params: Record<string, string>,
  width = 390,
  hasHistory = false
) {
  const replace = mock(
    (_href: Parameters<AppRouter['replace']>[0]) => undefined
  );
  const back = mock(() => undefined);
  const route = privacyRoute(params);
  const router: AppRouter = {
    push: () => undefined,
    replace,
    back,
    canGoBack: () => hasHistory,
  };
  const harness = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext
        scope="content"
        viewport={{ width, height: 768 }}
        destination={router}
      >
        <PrivacyScreenLayout task={route.task} fromAccount={route.fromAccount}>
          {null}
        </PrivacyScreenLayout>
      </TaskContext>
    </ClockProvider>
  ));
  return { replace, back };
}

// regression: privacy-breadcrumb-profile-href
test('Profile leads to the profile tab from the original privacy address', () => {
  const { replace } = mount({}, 1024);
  fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
  expect(replace).toHaveBeenCalledWith('/profile');
});

for (const [task, title] of [
  ['export', 'Export your data'],
  ['delete', 'Delete account'],
] as const) {
  test(`Back from Account’s ${task} link falls back to Account on a phone`, () => {
    const { replace } = mount({ task, from: 'account' });
    expect(screen.getByText(title)).toBeDefined();
    fireEvent.click(screen.getByTestId('nav-back'));
    expect(replace).toHaveBeenCalledWith('/more/account');
  });

  test(`Back from ${task} in Profile uses the privacy directory`, () => {
    const { replace } = mount({ task }, 1024);
    fireEvent.click(screen.getByRole('link', { name: 'Account privacy' }));
    expect(replace).toHaveBeenCalledWith('/profile/privacy');
  });
}

test('receipt Back preserves an existing history entry', () => {
  const { replace, back } = mount({ task: 'receipt' }, 390, true);
  fireEvent.click(screen.getByTestId('nav-back'));
  expect(back).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
});

test('a linked owner always selects export, even with a conflicting task', () => {
  const params = {
    accountId: 'another-account',
    task: 'delete',
    from: 'account',
  };
  expect(privacyRoute(params)).toEqual({
    task: 'export',
    accountId: 'another-account',
    fromAccount: false,
  });
  const { replace } = mount(params);
  fireEvent.click(screen.getByTestId('nav-back'));
  expect(replace).toHaveBeenCalledWith('/profile/privacy');
});

test('unknown tasks and return addresses never select a destructive default', () => {
  expect(privacyRoute({ task: 'confirm', from: 'account' })).toEqual({
    task: 'privacy',
    fromAccount: false,
  });
  expect(privacyRoute({ task: 'export', from: 'https://example.org' })).toEqual(
    {
      task: 'export',
      fromAccount: false,
    }
  );
});
