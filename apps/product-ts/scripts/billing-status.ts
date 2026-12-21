import { PLUS_MEMBERSHIP_OFFER } from '@libs/billing-shared-ts/plus-membership-offer';
import { validatePlusMembershipOffer } from '@libs/billing-shared-ts/validate-offer';
import type { EnvFile } from '@libs/infra-shared-ts/env-file';
import { envFile } from '@libs/infra-shared-ts/envs';
import type { PlusMembershipOffer } from '@pkgs/billing-root-shared-ts/offer';
import type { AgentTool } from '@pkgs/os-server-ts/tool-form';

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
    submit() {
      return new Promise((resolve) => {
        const report = collectBillingStatus();
        resolve({
          done: true,
          failed: !report.ok,
          data: report,
          content: JSON.stringify(report, null, 2),
        });
      });
    },
  };
}
