import { bindDecisions } from '@platform/dmn-shared/registry';
import { decide } from '@platform/policy-shared/decision';
import type { DenialReason } from '@platform/policy-shared/policy';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import { offlineRequest } from '@product/account-privacy-harness/offline-request';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { capabilityKey } from '@product/permissions-shared/capabilities';
import { CASE_NOW_MS, factsOf } from '@product/permissions-shared/people';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { decidePrivacyAccess } from '@product/permissions-shared/privacy-permission';
import {
  authorizeOperation,
  type ServerCase,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';

const REASONS = {
  requires_account: 'needs an account',
  requires_connection: 'needs a connection',
  requires_recent_proof: 'prove the account again',
} as const;

function hasReasonText(reason: DenialReason): reason is keyof typeof REASONS {
  return Object.hasOwn(REASONS, reason);
}

function proofTime(c: ServerCase) {
  return (
    c.nowMs -
    (c.input['account proof is less than 10 minutes old'] === 'yes'
      ? 0
      : 600_000)
  );
}

bindDecisions({
  spec: 'privacy-access',
  layers: {
    'server enforcement': serverEnforcementLayer({
      tables: BILLING_TABLES,
      operationFor(input) {
        const command =
          input['what they want to do'] === 'delete their account'
            ? 'confirmAccountDeletion'
            : 'requestPersonalDataExport';
        const operation =
          input['has a connection'] === 'yes'
            ? authorizeOperation(command)
            : offlineRequest;
        return (c) =>
          operation({
            ...c,
            env: {
              ...c.env,
              authenticatedAtMs: proofTime(c),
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
