import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { BillingScreenView } from '@product/billing-client/billing-screen-view';
import type { BillingView } from '@product/billing-client/billing-view-model';
import type { BillingActions } from '@product/billing-client/subscription-actions';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { render } from '@solidjs/testing-library';
import { BENEFITS } from './billing-matrix';

export const NO_ACTIONS: BillingActions = {
  subscribe: () => Promise.resolve(),
  manage: () => Promise.resolve(),
  unlock: () => undefined,
  checkAgain: async () => false,
};

export const STILL_ROUTER: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

export function renderView(
  view: BillingView | (() => BillingView),
  actions: BillingActions = NO_ACTIONS,
  viewport = { width: 1024, height: 768 }
) {
  const harness = createHarnessClock();
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={harness.clock} timers={harness.timers}>
        <TaskContext
          scope="conversation"
          viewport={viewport}
          destination={STILL_ROUTER}
        >
          <BillingScreenView
            view={typeof view === 'function' ? view() : view}
            benefits={BENEFITS}
            offer={SUBSCRIPTION_OFFER}
            locale="en-US"
            formatDate={(ms) => new Date(ms).toISOString().slice(0, 10)}
            actions={actions}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  return harness;
}
