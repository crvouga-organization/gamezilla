import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  cancel,
  credit,
  freeHosting,
} from '@product/app-shell-harness/journey-membership-return';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';

const { When, Then } = stepsFor<AppWorld>();
When(
  'an annual member changes to monthly, their card expires and the renewal is due',
  async (w) => start(w, 'Membership credit pays before an expired card', credit)
);
Then(
  'the unused membership credit pays for a new month and the membership stays active',
  async (w) => finish(w, 'Membership credit pays before an expired card')
);
When(
  'Alice hosts two spaces for free and starts a seven-day membership trial from Settings',
  async (w) =>
    start(
      w,
      'Free hosting continues through an optional membership trial',
      freeHosting
    )
);
Then('Alice still sees both spaces on the same account', async (w) =>
  finish(w, 'Free hosting continues through an optional membership trial')
);
When(
  'Alice cancels through the provider after her trial becomes a paid membership',
  async (w) =>
    start(w, 'Cancellation keeps access through the period and grace', cancel)
);
Then(
  'Alice keeps membership benefits until the paid period and its seven days of grace end, then returns to free access',
  async (w) =>
    finish(w, 'Cancellation keeps access through the period and grace')
);
