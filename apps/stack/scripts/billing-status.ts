import type { AgentTool } from '@platform/os-server/tool-form';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { validateSubscriptionOffer } from '@product/billing-shared/validate-offer';
import type { EnvFile } from '@product/infra-shared/env-file';
import { envFile } from '@product/infra-shared/envs';

export type BillingStatusReport = {
  readonly ok: boolean;
  readonly offerProblems: readonly string[];
  readonly provider: EnvFile['billing']['provider'];
};

export function collectBillingStatus(
  offer: SubscriptionOffer = SUBSCRIPTION_OFFER,
  prd: EnvFile = envFile('prd')
): BillingStatusReport {
  const offerProblems = validateSubscriptionOffer(offer);
  return {
    ok: offerProblems.length === 0,
    offerProblems,
    provider: prd.billing.provider,
  };
}

export function billingStatusTool(): AgentTool {
  return {
    agent: {
      inputs: {},
      notes:
        'Validate the subscription offer and inspect production billing configuration.',
    },
    title: 'Billing readiness',
    view: () => ({ task: 'report', subject: 'billing' }) as const,
    async submit() {
      const report = collectBillingStatus();
      return {
        done: true,
        failed: !report.ok,
        data: report,
        content: JSON.stringify(report, null, 2),
      };
    },
  };
}
