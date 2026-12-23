import { BILLING_TABLES } from '@product/billing-shared/tables';
import { capabilityKey } from '@product/permissions-shared/capabilities';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';
import { administrationServerLayer } from '@product/permissions-shared/server-layers';
import { bindDecisions } from '@platform/dmn-shared/registry';
import { decide } from '@platform/permissions-shared/decision';
import { policyAt } from '@platform/permissions-shared/policy';
import { resolveSubject } from '@platform/permissions-shared/resolve';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000123';
bindDecisions({
  spec: 'synthetic-population-access',
  layers: {
    'server enforcement': administrationServerLayer(BILLING_TABLES),
    'application decision': {
      decide(input) {
        const policy = policyAt(
          permissionPolicyForAdmins(
            input['authorized for this capability'] === 'yes'
              ? [ACCOUNT_ID]
              : []
          ),
          0
        );
        const subject = resolveSubject(
          policy,
          { auth: 'verified', accountId: ACCOUNT_ID },
          []
        );
        const decision = decide(
          policy,
          subject,
          capabilityKey(String(input['what they want to do']))
        );
        return {
          answer: decision.allowed ? 'yes' : 'no',
          reason: decision.allowed ? 'none' : 'permission required',
        };
      },
    },
  },
});
