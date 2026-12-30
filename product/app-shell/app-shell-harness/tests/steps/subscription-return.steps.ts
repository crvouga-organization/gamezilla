import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import {
  cancel,
  credit,
  freeHosting,
} from '@product/app-shell-harness/journey-subscription-return';

const { When, Then } = stepsFor<AppWorld>();
When(
  'an annual member changes to monthly, their card expires and the renewal is due',
  async (w) =>
    start(w, 'Subscription credit pays before an expired card', credit)
);
Then(
  'the unused subscription credit pays for a new month and the subscription stays active',
  async (w) => finish(w, 'Subscription credit pays before an expired card')
);
When(
  'Alice hosts two spaces for free and starts a seven-day subscription trial from Settings',
  async (w) =>
    start(
      w,
      'Hosting stays free during an optional subscription trial',
      freeHosting
    )
);
Then('Alice still sees both spaces on the same account', async (w) =>
  finish(w, 'Hosting stays free during an optional subscription trial')
);
When(
  'Alice cancels through the provider after her trial becomes a paid subscription',
  async (w) =>
    start(w, 'Cancellation keeps access through the period and grace', cancel)
);
Then(
  'Alice keeps offer benefits until the paid period and its seven days of grace end, then loses the subscription entitlement',
  async (w) =>
    finish(w, 'Cancellation keeps access through the period and grace')
);
