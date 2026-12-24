import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { validatePlusMembershipOffer } from '@product/billing-shared/validate-offer';
import type { EnvFile } from '@product/infra-shared/env-file';
import { envFile } from '@product/infra-shared/envs';
import type { PlusMembershipOffer } from '@platform/payments-shared/offer';
import type { AgentTool } from '@platform/os-server/tool-form';

export type BillingStatusReport = {
  readonly ok: boolean;
  readonly offerProblems: readonly string[];
  readonly provider: EnvFile['billing']['provider'];
  readonly adsenseEnabled: boolean;
};

export function collectBillingStatus(
  offer: PlusMembershipOffer = PLUS_MEMBERSHIP_OFFER,
  prd: EnvFile = envFile('prd')
): BillingStatusReport {
  const offerProblems = validatePlusMembershipOffer(offer);
  return {
    ok: offerProblems.length === 0,
    offerProblems,
    provider: prd.billing.provider,
    adsenseEnabled: prd.worker.adsense?.enabled ?? false,
  };
}

export function billingStatusTool(): AgentTool {
  return {
    agent: {
      inputs: {},
      notes:
        'Validate the Plus membership offer and inspect production billing and AdSense configuration.',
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
