import { BILLING_TABLES } from '@product/billing-shared/tables';
import { capabilityKey } from '@product/permissions-shared/capabilities';
import { CASE_NOW_MS, factsOf } from '@product/permissions-shared/people';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { decidePrivacyAccess } from '@product/permissions-shared/privacy-permission';
import {
  authorizeOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { bindDecisions } from '@platform/dmn-shared/registry';
import { decide } from '@platform/permissions-shared/decision';
import type { DenialReason } from '@platform/permissions-shared/policy';
import { policyAt } from '@platform/permissions-shared/policy';
import { resolveSubject } from '@platform/permissions-shared/resolve';

const REASONS = {
  requires_account: 'needs an account',
  requires_connection: 'needs a connection',
  requires_recent_proof: 'prove the account again',
} as const;

function hasReasonText(reason: DenialReason): reason is keyof typeof REASONS {
  return Object.hasOwn(REASONS, reason);
}

bindDecisions({
  spec: 'privacy-access',
  layers: {
    'server enforcement': serverEnforcementLayer({
      tables: BILLING_TABLES,
      operationFor(input) {
        if (input['has a connection'] !== 'yes') return null;
        const command =
          input['what they want to do'] === 'delete their account'
            ? 'confirmAccountDeletion'
            : 'requestPersonalDataExport';
        return (c) =>
          authorizeOperation(command)({
            ...c,
            env: {
              ...c.env,
              authenticatedAtMs:
                c.nowMs -
                (input['account proof is less than 10 minutes old'] === 'yes'
                  ? 0
                  : 600_000),
            },
          });
      },
    }),
    'application decision': {
      decide(input) {
        const policy = policyAt(DEFAULT_PERMISSION_POLICY, CASE_NOW_MS);
        const key = capabilityKey(String(input['what they want to do']));
        const account = decide(
          policy,
          resolveSubject(policy, factsOf(input, CASE_NOW_MS), []),
          key
        );
        const answer = decidePrivacyAccess(account, {
          connected: input['has a connection'] === 'yes',
          authenticatedAtMs:
            input['account proof is less than 10 minutes old'] === 'yes'
              ? CASE_NOW_MS
              : CASE_NOW_MS - 600_000,
          nowMs: CASE_NOW_MS,
        });
        const reason = answer.reason;
        return {
          answer: answer.allowed ? 'yes' : 'no',
          reason:
            reason === undefined
              ? 'none'
              : hasReasonText(reason)
                ? REASONS[reason]
                : reason,
        };
      },
    },
  },
});
