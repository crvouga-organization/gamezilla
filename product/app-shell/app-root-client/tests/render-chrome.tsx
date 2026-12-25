import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { DesignSystemProvider } from '@platform/design-system-client/testing';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskSession } from '@platform/ui-semantic-client/testing';

import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

const COMPACT = { width: 390, height: 844 };

export function renderChrome(
  ui: () => JSX.Element,
  layout: { readonly width: number; readonly height: number } = COMPACT
): void {
  const harness = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <DesignSystemProvider fixedLayout={layout}>
          <TaskSession>{ui()}</TaskSession>
        </DesignSystemProvider>
      </ClockProvider>
    </I18nProvider>
  ));
}
