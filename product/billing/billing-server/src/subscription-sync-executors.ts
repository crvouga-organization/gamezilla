import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import {
  BILLING_OPERATION_REJECTIONS,
  confirmCheckoutReturn,
  refreshSubscription,
} from '@product/billing-shared/billing-operations';
import type { BillingServices } from './billing-execution';
import { billingRun, refuse } from './billing-execution';
import { confirmPaidCheckout } from './confirm-paid-checkout';
import { reconcileAccountSubscription } from './reconcile-account-subscription';
import { selectReturnProvider } from './resolve-billing-provider';

const REFUSALS = BILLING_OPERATION_REJECTIONS;

export function confirmReturnExecutor(services: BillingServices) {
  return implementMutation(confirmCheckoutReturn, {
    execute: async (ctx, { sessionId, provider }) => {
      const run = billingRun(services, ctx);
      const target = await selectReturnProvider(run, ctx, provider);
      if (target === undefined)
        throw refuse(
          REFUSALS.providerUnavailable,
          'The billing provider is unavailable.'
        );
      const outcome = await confirmPaidCheckout({
        deps: run.deps,
        provider: target,
        accountId: run.accountId,
        sessionId,
      });
      if (outcome.kind === 'unavailable')
        throw refuse(
          REFUSALS.providerUnavailable,
          'The billing provider is unavailable.'
        );
      if (outcome.kind === 'taken')
        throw refuse(
          REFUSALS.customerTaken,
          'Billing customer belongs to another account.'
        );
      return { confirmed: outcome.kind === 'confirmed' };
    },
  });
}

export function refreshExecutor(services: BillingServices) {
  return implementMutation(refreshSubscription, {
    execute: async (ctx) => {
      const run = billingRun(services, ctx);
      const outcome = await reconcileAccountSubscription({
        deps: run.deps,
        accountId: run.accountId,
      });
      if (outcome.kind === 'unavailable')
        throw refuse(
          REFUSALS.providerUnavailable,
          'The billing provider is unavailable.'
        );
      return { confirmed: outcome.kind === 'live' };
    },
  });
}
