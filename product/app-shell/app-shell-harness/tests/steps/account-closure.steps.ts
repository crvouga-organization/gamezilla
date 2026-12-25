import { closeAccount } from '@libs/runtime-harness-ts/journey-account-closure';
import {
  type AppWorld,
  finish,
  start,
} from '@libs/runtime-harness-ts/journey-route';
import { stepsFor } from '@pkgs/gherkin-shared-ts/registry';

const { When, Then } = stepsFor<AppWorld>();
When(
  'Alice exports her account and confirms permanent deletion while the payment provider is unavailable',
  async (w) =>
    start(w, 'Export, expiry and permanent account deletion', closeAccount)
);
Then(
  'Alice has a complete export within one day, cancellation finishes when the provider returns and the app reopens for a guest',
  async (w) => finish(w, 'Export, expiry and permanent account deletion')
);
