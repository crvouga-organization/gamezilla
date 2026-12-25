import { describe, expect, mock, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PrivacyScreenLayout } from '@product/account-privacy-client/privacy-screen-layout';

import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';

describe('account privacy breadcrumb', () => {
  test('Profile leads to the profile tab', () => {
    // regression: privacy-breadcrumb-profile-href
    const replace = mock(
      (_href: Parameters<AppRouter['replace']>[0]) => undefined
    );
    const router: AppRouter = {
      push: () => undefined,
      replace,
      back: () => undefined,
      canGoBack: () => false,
    };
    const harness = createHarnessClock();
    const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
    render(() => (
      <I18nProvider i18n={i18n}>
        <ClockProvider clock={harness.clock} timers={harness.timers}>
          <TaskContext
            scope="content"
            viewport={{ width: 1024, height: 768 }}
            destination={router}
          >
            <PrivacyScreenLayout>{null}</PrivacyScreenLayout>
          </TaskContext>
        </ClockProvider>
      </I18nProvider>
    ));
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0]?.[0]).toBe('/profile');
    cleanup();
  });
});
