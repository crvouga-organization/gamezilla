import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  cancel,
  credit,
  unlock,
} from '@product/app-shell-harness/journey-membership-return';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';

const { When, Then } = stepsFor<AppWorld>();
When(
  'an annual member changes to monthly, their card expires and the renewal is due',
  async (w) => start(w, 'Plus credit pays before an expired card', credit)
);
Then(
  'the unused Plus credit pays for a new month and the membership stays active',
  async (w) => finish(w, 'Plus credit pays before an expired card')
);
When(
  'Alice reaches her one-space limit and starts a seven-day Plus trial from that notice',
  async (w) => start(w, 'Plus unlocks another hosted space', unlock)
);
Then(
  'Alice can host two different spaces at once on the same account',
  async (w) => finish(w, 'Plus unlocks another hosted space')
);
When(
  'Alice cancels through the provider after her trial converts to paid Plus',
  async (w) =>
    start(w, 'Cancellation keeps access through the period and grace', cancel)
);
Then(
  'Alice keeps Plus until the paid period and its seven days of grace end, then returns to free access',
  async (w) =>
    finish(w, 'Cancellation keeps access through the period and grace')
);
